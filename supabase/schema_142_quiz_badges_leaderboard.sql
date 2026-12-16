-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz, Phase 2: badges + leaderboard
-- Apply after schema_141.
--
-- Badges: an editable set of score bands (6 tiers by default, matching the student app).
-- Leaderboard: Today / This sales week (Sat–Fri) / This month, in Dhaka time.
--   * every quiz in the period that has CLOSED counts for every agent in its audience;
--     a missed quiz counts as 0% (absent).
--   * a quiz still open counts only for agents who have already finished it.
--   * ties are broken by the faster average finish time (absent = slowest).
-- ============================================================

create table if not exists quiz_badge_bands (
  id uuid primary key default gen_random_uuid(),
  min_percent numeric not null check (min_percent >= 0 and min_percent <= 100),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  color text not null default '#304090' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  show_on_leaderboard boolean not null default true,
  sort_order int not null,
  unique (min_percent)
);

alter table quiz_badge_bands enable row level security;

-- Everyone signed in can read the bands (agents need them to see their own badge). No write policy:
-- bands change only through set_quiz_badge_bands().
drop policy if exists quiz_badge_bands_select on quiz_badge_bands;
create policy quiz_badge_bands_select on quiz_badge_bands
  for select to authenticated using (true);

insert into quiz_badge_bands (min_percent, label, color, show_on_leaderboard, sort_order)
select * from (values
  (90::numeric, 'Nikhut Grand Master', '#C02080', true, 1),
  (70::numeric, 'Medhar Agun',         '#E0A010', true, 2),
  (50::numeric, 'Cheshtar Master',     '#304090', true, 3),
  (30::numeric, 'Ghoshamaja Joddha',   '#2E9E5B', false, 4),
  (20::numeric, 'Phire Darao Fighter', '#E03050', false, 5),
  (0::numeric,  'Ghumonto Protibha',   '#6B6F85', false, 6)
) v(min_percent, label, color, show_on_leaderboard, sort_order)
where not exists (select 1 from quiz_badge_bands);

-- Replace the whole set. Needs a band starting at 0 so every score lands in one band.
create or replace function set_quiz_badge_bands(p_bands jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b jsonb;
  v_n int := 0;
  v_has_zero boolean := false;
begin
  if not can_manage_quizzes() then
    raise exception 'You don''t have permission to change badges.';
  end if;
  if p_bands is null or jsonb_typeof(p_bands) <> 'array' or jsonb_array_length(p_bands) < 1 or jsonb_array_length(p_bands) > 12 then
    raise exception 'Give between 1 and 12 badges.';
  end if;

  for b in select * from jsonb_array_elements(p_bands) loop
    if (b ->> 'min_percent') is null or (b ->> 'min_percent')::numeric < 0 or (b ->> 'min_percent')::numeric > 100 then
      raise exception 'Each badge needs a starting score between 0 and 100.';
    end if;
    if char_length(btrim(coalesce(b ->> 'label', ''))) = 0 then
      raise exception 'Each badge needs a name.';
    end if;
    if (b ->> 'min_percent')::numeric = 0 then v_has_zero := true; end if;
  end loop;
  if not v_has_zero then raise exception 'One badge must start at 0 so every score gets a badge.'; end if;
  if (select count(distinct (e ->> 'min_percent')::numeric) from jsonb_array_elements(p_bands) e) <> jsonb_array_length(p_bands) then
    raise exception 'Two badges can''t start at the same score.';
  end if;

  delete from quiz_badge_bands where true;  -- Supabase refuses a bare DELETE (safeupdate)
  for b in select * from jsonb_array_elements(p_bands) loop
    v_n := v_n + 1;
    insert into quiz_badge_bands (min_percent, label, color, show_on_leaderboard, sort_order)
    values (
      (b ->> 'min_percent')::numeric,
      btrim(b ->> 'label'),
      coalesce(nullif(b ->> 'color', ''), '#304090'),
      coalesce((b ->> 'show_on_leaderboard')::boolean, true),
      v_n
    );
  end loop;
end;
$$;
revoke all on function set_quiz_badge_bands(jsonb) from public;
grant execute on function set_quiz_badge_bands(jsonb) to authenticated;

-- ------------------------------------------------------------
-- Leaderboard rows (ranking per view — overall / site / Team Lead — is done by the app)
-- ------------------------------------------------------------
create or replace function quiz_leaderboard(p_period text)
returns table(
  agent_id uuid, agent_name text, site_name text, team_name text,
  team_leader_id uuid, team_leader_name text,
  quizzes_total int, quizzes_taken int,
  avg_percent numeric, avg_seconds numeric, is_me boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_from date;
  v_to date;
  v_me uuid := current_app_user_id();
begin
  if v_me is null then return; end if;
  if p_period = 'today' then
    v_from := v_today; v_to := v_today;
  elsif p_period = 'week' then
    v_from := sales_week_start(v_today); v_to := v_from + 6;
  elsif p_period = 'month' then
    v_from := date_trunc('month', v_today)::date; v_to := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  else
    raise exception 'Period must be today, week or month.';
  end if;

  perform quiz_finalize_expired();

  return query
  with qs as (
    select q.id, q.window_end
    from quizzes q
    where q.status = 'published'
      and (q.window_start at time zone 'Asia/Dhaka')::date between v_from and v_to
  ),
  pairs as (
    select qs.id as quiz_id, qs.window_end, a.aid
    from qs, lateral quiz_audience(qs.id) as a(aid)
  ),
  counted as (
    select p.aid,
           coalesce(t.score_percent, 0) as pct,
           t.time_taken_seconds as secs
    from pairs p
    left join quiz_attempts t on t.quiz_id = p.quiz_id and t.agent_id = p.aid
    where t.status in ('submitted', 'expired')
       or (t.id is null and p.window_end < now())
  ),
  agg as (
    select c.aid,
           count(*)::int as n_total,
           count(*) filter (where c.secs is not null)::int as n_taken,
           round(avg(c.pct), 1) as avg_pct,
           round(avg(coalesce(c.secs, 100000)), 0) as avg_secs
    from counted c
    group by c.aid
  )
  select u.id, u.name, u.site_name, u.team_name, u.team_leader_id, tl.name,
         g.n_total, g.n_taken, g.avg_pct, g.avg_secs, (u.id = v_me)
  from agg g
  join users u on u.id = g.aid
  left join users tl on tl.id = u.team_leader_id
  order by g.avg_pct desc, g.avg_secs asc, u.name asc;
end;
$$;
revoke all on function quiz_leaderboard(text) from public;
grant execute on function quiz_leaderboard(text) to authenticated;

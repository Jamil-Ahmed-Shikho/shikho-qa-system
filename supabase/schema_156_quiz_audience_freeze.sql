-- ============================================================
-- schema_156: who a quiz was for is locked when it closes. Until then the list is live (a newly
-- certified agent with a login joins; a discontinued, not-certified or deactivated one drops out).
-- After the closing time, certification, deactivation, team or Team Lead changes don't touch it.
-- ============================================================
alter table quizzes add column if not exists audience_frozen_at timestamptz;

create table if not exists quiz_audience_snapshot (
  quiz_id uuid not null references quizzes(id) on delete cascade,
  agent_id uuid not null references users(id) on delete cascade,
  team_name text,
  site_name text,
  team_leader_id uuid,
  primary key (quiz_id, agent_id)
);
alter table quiz_audience_snapshot enable row level security;  -- no policies: only the functions below read it

create or replace function quiz_audience_live(p_quiz_id uuid)
returns table(agent_id uuid, team_name text, site_name text, team_leader_id uuid)
language sql stable security definer set search_path = public
as $$
  select u.id, u.team_name, u.site_name, u.team_leader_id
  from users u
  join quizzes q on q.id = p_quiz_id
  where u.role = 'agent' and u.is_active and u.account_status = 'active'
    and u.employment_stage = any (case when q.include_ojt then array['active', 'ojt', 're_training'] else array['active'] end)
    and (
      (cardinality(q.agent_ids) > 0 and u.id = any (q.agent_ids))
      or (
        cardinality(q.agent_ids) = 0
        and (q.all_teams or u.team_name = any (q.team_names))
        and (cardinality(q.site_names) = 0 or u.site_name = any (q.site_names))
        and (cardinality(q.team_leader_ids) = 0 or u.team_leader_id = any (q.team_leader_ids))
      )
    );
$$;

create or replace function quiz_audience_rows(p_quiz_id uuid)
returns table(agent_id uuid, team_name text, site_name text, team_leader_id uuid)
language sql stable security definer set search_path = public
as $$
  select s.agent_id, s.team_name, s.site_name, s.team_leader_id
  from quiz_audience_snapshot s where s.quiz_id = p_quiz_id
  union all
  select l.agent_id, l.team_name, l.site_name, l.team_leader_id
  from quizzes q cross join lateral quiz_audience_live(q.id) l
  where q.id = p_quiz_id and q.audience_frozen_at is null;
$$;

create or replace function quiz_audience(p_quiz_id uuid)
returns setof uuid
language sql stable security definer set search_path = public
as $$ select agent_id from quiz_audience_rows(p_quiz_id); $$;

create or replace function quiz_freeze_closed()
returns void
language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  for r in select id from quizzes
           where status = 'published' and window_end < now() and audience_frozen_at is null for update
  loop
    insert into quiz_audience_snapshot (quiz_id, agent_id, team_name, site_name, team_leader_id)
    select r.id, l.agent_id, l.team_name, l.site_name, l.team_leader_id from quiz_audience_live(r.id) l
    on conflict do nothing;
    update quizzes set audience_frozen_at = now() where id = r.id;
  end loop;
end;
$$;

revoke all on function quiz_audience_live(uuid) from public, anon, authenticated;
revoke all on function quiz_audience_rows(uuid) from public, anon, authenticated;
revoke all on function quiz_audience(uuid) from public, anon, authenticated;
revoke all on function quiz_freeze_closed() from public, anon, authenticated;
revoke all on function quiz_finalize_attempt(uuid, text) from public, anon, authenticated;

-- Lock closed quizzes BEFORE any change to a person is applied, so no timed job is needed.
create or replace function quiz_freeze_before_user_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform quiz_freeze_closed();
  return null;
end;
$$;
drop trigger if exists trg_quiz_freeze_users on users;
create trigger trg_quiz_freeze_users
  before insert or delete or update of role, is_active, account_status, employment_stage, team_name, site_name, team_leader_id
  on users for each statement execute function quiz_freeze_before_user_change();

-- Quizzes already closed: lock them now, leaving out people who certified or joined after they ended.
select quiz_freeze_closed();
delete from quiz_audience_snapshot s using quizzes q, users u
where q.id = s.quiz_id and u.id = s.agent_id
  and (u.created_at > q.window_end
       or exists (select 1 from ojt_status_history h where h.agent_id = s.agent_id and h.to_stage = 'active' and h.changed_at > q.window_end))
  and not exists (select 1 from quiz_attempts a where a.quiz_id = s.quiz_id and a.agent_id = s.agent_id);

-- Extending never changes who the quiz was for.
create or replace function extend_quiz_window(p_quiz_id uuid, p_new_end timestamptz, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare q quizzes%rowtype;
begin
  if not can_manage_quizzes() then raise exception 'You don''t have permission to change quizzes.'; end if;
  if coalesce(btrim(p_reason), '') = '' or length(p_reason) > 300 then
    raise exception 'Write a short reason (up to 300 characters).';
  end if;
  select * into q from quizzes where id = p_quiz_id for update;
  if not found or q.status <> 'published' then raise exception 'Only a published quiz can be extended.'; end if;
  if q.window_start < now() - interval '7 days' then raise exception 'This quiz is more than 7 days old and can''t be reopened.'; end if;
  if p_new_end is null or p_new_end <= now() or p_new_end <= q.window_end then
    raise exception 'The new closing time must be later than now and later than the current closing time.';
  end if;
  if p_new_end > greatest(now(), q.window_end) + interval '24 hours' then
    raise exception 'A quiz can be extended by at most 24 hours at a time.';
  end if;
  perform quiz_freeze_closed();  -- reopening keeps the list the quiz closed with
  update quizzes set window_end = p_new_end where id = p_quiz_id;
  insert into audit_log (actor_id, action, table_name, record_id, before_data, after_data)
  values (current_app_user_id(), 'quiz.extended', 'quizzes', p_quiz_id,
    jsonb_build_object('window_end', q.window_end),
    jsonb_build_object('window_end', p_new_end, 'reason', btrim(p_reason)));
end;
$$;
revoke all on function extend_quiz_window(uuid, timestamptz, text) from public;
grant execute on function extend_quiz_window(uuid, timestamptz, text) to authenticated;

-- Reports use the team, site and Team Lead as they were when the quiz closed.
create or replace function quiz_day_report(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v jsonb;
begin
  if not can_manage_quizzes() then return null; end if;
  if not exists (select 1 from quizzes where status = 'published' and (window_start at time zone 'Asia/Dhaka')::date = p_date) then
    return null;
  end if;
  perform quiz_finalize_expired();

  with qs as (
    select id, title, window_start, window_end, duration_seconds, question_count from quizzes
    where status = 'published' and (window_start at time zone 'Asia/Dhaka')::date = p_date
  ),
  rw as (
    select qs.id as quiz_id, a.agent_id, a.team_name, a.site_name, a.team_leader_id,
           coalesce(t.status in ('submitted', 'expired'), false) as attempted,
           case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end as pct,
           case when t.status in ('submitted', 'expired') then t.time_taken_seconds end as secs
    from qs
    cross join lateral quiz_audience_rows(qs.id) as a
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id
  ),
  aud as (
    select r.agent_id, u.name, coalesce(r.site_name, '—') as site, quiz_channel(r.team_name, r.site_name) as channel,
           r.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name,
           r.attempted, r.pct, r.secs
    from (
      select agent_id, max(team_name) as team_name, max(site_name) as site_name, (array_agg(team_leader_id))[1] as team_leader_id,
             bool_or(attempted) as attempted, avg(pct) as pct, avg(secs) as secs from rw group by agent_id
    ) r
    join users u on u.id = r.agent_id
    left join users tl on tl.id = r.team_leader_id
  ),
  tot as (
    select count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all,
           round(avg(secs) filter (where attempted), 0) as avg_secs
    from aud
  ),
  sessions as (
    select qs.id as quiz_id, qs.title, qs.window_start, qs.window_end, qs.question_count,
           count(rw.agent_id)::int as audience, count(*) filter (where rw.attempted)::int as attempted
    from qs left join rw on rw.quiz_id = qs.id
    group by qs.id, qs.title, qs.window_start, qs.window_end, qs.question_count
    order by qs.window_start, qs.title
  ),
  by_channel as (
    select channel, count(*)::int as audience, count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by channel
    order by array_position(array['Dhaka Telesales', 'Jashore Telesales', 'Customer Experience', 'Retention', 'TS3P'], channel), channel
  ),
  by_tl as (
    select team_leader_id as tl_id, tl_name, min(channel) as channel, count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by team_leader_id, tl_name
    order by round(avg(coalesce(pct, 0)), 1) desc, tl_name
  ),
  absent_rows as (
    select name, tl_name, channel from aud where not attempted order by tl_name, name limit 60
  ),
  top_rows as (
    select name, channel, tl_name, round(pct, 1) as pct, round(secs, 0) as secs from aud
    where attempted order by pct desc, secs asc nulls last, name limit 5
  ),
  qstats as (
    select qq.question_text,
           count(*)::int as answered,
           round(100.0 * count(*) filter (where (t.answers ->> x.qid::text) = qq.correct_index::text) / count(*), 0) as correct_pct
    from quiz_attempts t
    join qs on qs.id = t.quiz_id
    cross join lateral unnest(t.question_ids) as x(qid)
    join quiz_questions qq on qq.id = x.qid
    where t.status in ('submitted', 'expired')
    group by qq.id, qq.question_text
    having count(*) >= 2
    order by correct_pct asc, qq.question_text
    limit 5
  )
  select jsonb_build_object(
    'date', p_date,
    'closed', (select bool_and(window_end < now()) from qs),
    'totals', (select to_jsonb(tot) from tot),
    'sessions', coalesce((select jsonb_agg(to_jsonb(sessions)) from sessions), '[]'::jsonb),
    'by_channel', coalesce((select jsonb_agg(to_jsonb(by_channel)) from by_channel), '[]'::jsonb),
    'by_tl', coalesce((select jsonb_agg(to_jsonb(by_tl)) from by_tl), '[]'::jsonb),
    'absentees', coalesce((select jsonb_agg(to_jsonb(absent_rows)) from absent_rows), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(top_rows)) from top_rows), '[]'::jsonb),
    'hardest', coalesce((select jsonb_agg(to_jsonb(qstats)) from qstats), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke all on function quiz_day_report(date) from public;
grant execute on function quiz_day_report(date) to authenticated;
create or replace function quiz_range_report(p_period text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_from date;
  v_to date;
  v jsonb;
begin
  if not can_manage_quizzes() then return null; end if;
  if p_period = 'week' then v_from := sales_week_start(v_today); v_to := v_from + 6;
  elsif p_period = 'last_week' then v_from := sales_week_start(v_today) - 7; v_to := v_from + 6;
  elsif p_period = 'month' then v_from := date_trunc('month', v_today)::date; v_to := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  elsif p_period = 'last_month' then v_from := (date_trunc('month', v_today) - interval '1 month')::date; v_to := (date_trunc('month', v_today) - interval '1 day')::date;
  else raise exception 'Period must be week, last_week, month or last_month.'; end if;

  perform quiz_finalize_expired();

  with qs as (
    select id, (window_start at time zone 'Asia/Dhaka')::date as day from quizzes
    where status = 'published' and window_end < now()
      and (window_start at time zone 'Asia/Dhaka')::date between v_from and v_to
  ),
  ad as (
    select qs.day, a.agent_id,
           max(a.team_name) as team_name, max(a.site_name) as site_name, (array_agg(a.team_leader_id))[1] as team_leader_id,
           coalesce(bool_or(t.status in ('submitted', 'expired')), false) as attempted,
           avg(case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end) as pct
    from qs
    cross join lateral quiz_audience_rows(qs.id) as a
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id
    group by qs.day, a.agent_id
  ),
  rw as (
    select ad.day, ad.agent_id, u.name, quiz_channel(ad.team_name, ad.site_name) as channel,
           ad.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name, ad.attempted, ad.pct
    from ad
    join users u on u.id = ad.agent_id
    left join users tl on tl.id = ad.team_leader_id
  ),
  tt as (
    select (select count(*) from qs)::int as quizzes,
           (select count(distinct day) from qs)::int as days,
           count(distinct agent_id)::int as agents,
           count(*)::int as slots,
           count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw
  ),
  pd as (
    select day, count(*)::int as audience, count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by day order by day
  ),
  bych as (
    select channel, count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by channel
    order by array_position(array['Dhaka Telesales', 'Jashore Telesales', 'Customer Experience', 'Retention', 'TS3P'], channel), channel
  ),
  bytl as (
    select team_leader_id as tl_id, tl_name, min(channel) as channel, count(distinct agent_id)::int as agents,
           count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by team_leader_id, tl_name
    order by round(avg(coalesce(pct, 0)), 1) desc, tl_name
  ),
  ba as (
    select agent_id, name, tl_name, channel, count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by agent_id, name, tl_name, channel
  ),
  ma as (
    select name, tl_name, channel, (slots - attended) as missed, slots from ba
    where slots > attended order by (slots - attended) desc, name limit 15
  ),
  tp as (
    select name, tl_name, channel, attended, slots, avg_all from ba
    where attended > 0 order by avg_all desc, attended desc, name limit 10
  )
  select jsonb_build_object(
    'period', p_period, 'from', v_from, 'to', v_to,
    'totals', (select to_jsonb(tt) from tt),
    'days', coalesce((select jsonb_agg(to_jsonb(pd)) from pd), '[]'::jsonb),
    'by_channel', coalesce((select jsonb_agg(to_jsonb(bych)) from bych), '[]'::jsonb),
    'by_tl', coalesce((select jsonb_agg(to_jsonb(bytl)) from bytl), '[]'::jsonb),
    'most_missed', coalesce((select jsonb_agg(to_jsonb(ma)) from ma), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(tp)) from tp), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke all on function quiz_range_report(text) from public;
grant execute on function quiz_range_report(text) to authenticated;
-- Past scores stay; people who have left are not listed.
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
  where u.is_active and u.employment_stage not in ('discontinued', 'not_certified')
  order by g.avg_pct desc, g.avg_secs asc, u.name asc;
end;
$$;
revoke all on function quiz_leaderboard(text) from public;
grant execute on function quiz_leaderboard(text) to authenticated;

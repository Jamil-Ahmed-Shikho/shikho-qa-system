-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz: one report per day by channel, and weekly schedules (schema_152). Apply after 151.
--
-- 1. quiz_day_report / quiz_range_report: every quiz that starts on one Dhaka day is ONE result, and an
--    agent is counted once per day (attended if they finished any of that day's quizzes). So Sales at
--    10:00 and CX at 2:00 still make a single report. They replace quiz_report / quiz_period_report,
--    which are left in place until the new code is live.
-- 2. quiz_schedules: set up once (teams, weekdays, time); generate_scheduled_quizzes() creates and
--    publishes the coming days' quizzes, skipping holidays.
-- ============================================================

create or replace function quiz_channel(p_team text, p_site text)
returns text language sql immutable as $$
  select case
    when p_team = 'Telesales' then coalesce(p_site || ' ', '') || 'Telesales'
    when p_team in ('CX Inbound', 'CX Non-Voice', 'Engagement') then 'Customer Experience'
    else coalesce(p_team, 'No team')
  end;
$$;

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
    select qs.id as quiz_id, a.aid as agent_id,
           coalesce(t.status in ('submitted', 'expired'), false) as attempted,
           case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end as pct,
           case when t.status in ('submitted', 'expired') then t.time_taken_seconds end as secs
    from qs
    cross join lateral quiz_audience(qs.id) as a(aid)
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.aid
  ),
  aud as (
    select r.agent_id, u.name, coalesce(u.site_name, '—') as site, quiz_channel(u.team_name, u.site_name) as channel,
           u.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name,
           r.attempted, r.pct, r.secs
    from (
      select agent_id, bool_or(attempted) as attempted, avg(pct) as pct, avg(secs) as secs from rw group by agent_id
    ) r
    join users u on u.id = r.agent_id
    left join users tl on tl.id = u.team_leader_id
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

-- Weekly / monthly: closed quizzes only; one slot per agent per day.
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
    select qs.day, a.aid as agent_id,
           coalesce(bool_or(t.status in ('submitted', 'expired')), false) as attempted,
           avg(case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end) as pct
    from qs
    cross join lateral quiz_audience(qs.id) as a(aid)
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.aid
    group by qs.day, a.aid
  ),
  rw as (
    select ad.day, ad.agent_id, u.name, quiz_channel(u.team_name, u.site_name) as channel,
           u.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name, ad.attempted, ad.pct
    from ad
    join users u on u.id = ad.agent_id
    left join users tl on tl.id = u.team_leader_id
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

-- ------------------------------------------------------------
-- Schedules
-- ------------------------------------------------------------
create table quiz_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  language text not null default 'en' check (language in ('bn', 'en')),
  team_names text[] not null check (cardinality(team_names) > 0),
  site_names text[] not null default '{}',
  weekdays int[] not null check (cardinality(weekdays) > 0 and weekdays <@ array[0,1,2,3,4,5,6]),  -- 0 = Sunday
  start_time time not null,                                  -- Dhaka time
  open_minutes int not null default 30 check (open_minutes between 5 and 720),
  duration_seconds int not null default 300 check (duration_seconds between 60 and 3600),
  question_count int not null default 10 check (question_count between 1 and 50),
  topics text[] not null default '{}',                       -- empty = any topic
  include_ojt boolean not null default false,
  send_invites boolean not null default true,
  active boolean not null default true,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
alter table quiz_schedules enable row level security;
create policy quiz_schedules_manage on quiz_schedules for all to authenticated
  using (can_manage_quizzes()) with check (can_manage_quizzes());

alter table quizzes add column if not exists schedule_id uuid references quiz_schedules(id) on delete set null;
alter table quizzes add column if not exists schedule_date date;
-- One quiz per schedule per day, ever: a cancelled or re-drafted one is not created again.
create unique index if not exists idx_quizzes_schedule_day on quizzes(schedule_id, schedule_date) where schedule_id is not null;

create or replace function generate_scheduled_quizzes(p_days int default 7)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s quiz_schedules%rowtype;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  d date;
  v_start timestamptz;
  v_sites text[];
  v_id uuid;
  v_have int;
  v_created jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_cancelled jsonb := '[]'::jsonb;
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('quiz_schedule'));

  -- A holiday added after a quiz was created cancels it, if it hasn't started.
  for r in
    update quizzes z set status = 'cancelled', cancelled_at = now()
    where z.schedule_id is not null and z.status = 'published' and z.window_start > now()
      and exists (select 1 from holidays h where h.holiday_date = z.schedule_date and h.site_name is null)
    returning z.id
  loop
    v_cancelled := v_cancelled || to_jsonb(r.id);
  end loop;

  for s in select * from quiz_schedules where active order by start_time, name loop
    for i in 0 .. greatest(least(p_days, 14), 1) - 1 loop
      d := v_today + i;
      continue when not (extract(dow from d)::int = any (s.weekdays));
      continue when exists (select 1 from quizzes where schedule_id = s.id and schedule_date = d);
      v_start := (d + s.start_time) at time zone 'Asia/Dhaka';
      continue when v_start <= now();
      continue when exists (select 1 from holidays h where h.holiday_date = d and h.site_name is null);

      v_sites := s.site_names;
      if exists (select 1 from holidays h where h.holiday_date = d and h.site_name is not null) then
        v_sites := array(
          select x from unnest(case when cardinality(s.site_names) = 0 then array['Dhaka', 'Jashore'] else s.site_names end) as x
          where x not in (select h.site_name from holidays h where h.holiday_date = d and h.site_name is not null)
        );
        continue when cardinality(v_sites) = 0;
      end if;

      -- Someone already made a quiz by hand for these people that day.
      continue when exists (
        select 1 from quizzes z
        where z.schedule_id is null and z.status in ('draft', 'published')
          and (z.window_start at time zone 'Asia/Dhaka')::date = d
          and cardinality(z.agent_ids) = 0
          and (z.all_teams or z.team_names && s.team_names)
          and (cardinality(z.site_names) = 0 or cardinality(v_sites) = 0 or z.site_names && v_sites)
      );

      select count(*)::int into v_have from quiz_questions qq
        left join quiz_sources src on src.id = qq.source_id
       where qq.status = 'approved' and qq.language = s.language
         and (cardinality(s.topics) = 0 or qq.topic = any (s.topics))
         and (src.valid_until is null or src.valid_until >= d);
      if v_have < s.question_count then
        v_problems := v_problems || jsonb_build_object('schedule', s.name, 'date', d,
          'problem', format('Only %s approved questions match; %s are needed.', v_have, s.question_count));
        continue;
      end if;

      insert into quizzes (title, language, all_teams, team_names, site_names, include_ojt, window_start, window_end,
                           duration_seconds, question_count, created_by, status, schedule_id, schedule_date)
      values (s.name || ' — ' || to_char(d, 'FMDD Mon YYYY'), s.language, false, s.team_names, v_sites, s.include_ojt,
              v_start, v_start + make_interval(mins => s.open_minutes), s.duration_seconds, s.question_count,
              s.created_by, 'draft', s.id, d)
      returning id into v_id;

      -- Least recently used first, so questions rotate. Up to 4 x the quiz length for mixing under one Team Lead.
      insert into quiz_pool (quiz_id, question_id)
      select v_id, qq.id from quiz_questions qq
        left join quiz_sources src on src.id = qq.source_id
        left join lateral (
          select max(z.window_start) as last_used from quiz_pool p join quizzes z on z.id = p.quiz_id
          where p.question_id = qq.id and z.status = 'published'
        ) u on true
       where qq.status = 'approved' and qq.language = s.language
         and (cardinality(s.topics) = 0 or qq.topic = any (s.topics))
         and (src.valid_until is null or src.valid_until >= d)
       order by u.last_used asc nulls first, random()
       limit s.question_count * 4;

      if not exists (select 1 from quiz_audience(v_id)) then
        delete from quizzes where id = v_id;
        v_problems := v_problems || jsonb_build_object('schedule', s.name, 'date', d, 'problem', 'No agents with an active login match these teams.');
        continue;
      end if;

      update quizzes set status = 'published', published_by = s.created_by, published_at = now() where id = v_id;
      v_created := v_created || jsonb_build_object('id', v_id, 'invites', s.send_invites);
    end loop;
  end loop;

  return jsonb_build_object('created', v_created, 'problems', v_problems, 'cancelled', v_cancelled);
end;
$$;
revoke all on function generate_scheduled_quizzes(int) from public;
revoke all on function generate_scheduled_quizzes(int) from anon, authenticated;
grant execute on function generate_scheduled_quizzes(int) to service_role;

-- Calendar invite list for the server job (no signed-in person there).
create or replace function quiz_calendar_targets_system(p_quiz_id uuid)
returns table(agent_id uuid, agent_name text, agent_email text, tl_id uuid, tl_name text, tl_email text)
language sql
security definer
set search_path = public
as $$
  select u.id, u.name, u.email, u.team_leader_id, tl.name, tl.email
  from quiz_audience(p_quiz_id) as a(aid)
  join users u on u.id = a.aid
  left join users tl on tl.id = u.team_leader_id and tl.is_active and tl.account_status = 'active'
  where u.email is not null;
$$;
revoke all on function quiz_calendar_targets_system(uuid) from public;
revoke all on function quiz_calendar_targets_system(uuid) from anon, authenticated;
grant execute on function quiz_calendar_targets_system(uuid) to service_role;

-- A published quiz that hasn't opened can go back to draft so it can be changed.
create or replace function unpublish_quiz(p_quiz_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not can_manage_quizzes() then raise exception 'You don''t have permission to change quizzes.'; end if;
  update quizzes set status = 'draft', published_at = null, published_by = null
   where id = p_quiz_id and status = 'published' and window_start > now()
     and not exists (select 1 from quiz_attempts where quiz_id = p_quiz_id);
  if not found then raise exception 'Only a published quiz that hasn''t opened yet can go back to draft.'; end if;
end;
$$;
revoke all on function unpublish_quiz(uuid) from public;
grant execute on function unpublish_quiz(uuid) to authenticated;

-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz: weekly/monthly report + calendar invite bookkeeping (schema_146). Apply after 145.
-- quiz_period_report(period): every CLOSED published quiz whose window started in the period, rolled up
--   (attendance and score by site and Team Lead, agents who missed most, top agents, a line per quiz).
--   Managers only. Absent = 0 in the "all agents" average, same as the daily report.
-- quiz_calendar_targets(quiz): who should get the calendar invite (agents with a real login + their Team Lead).
-- quiz_calendar_events: which Google Calendar events were created for a quiz (service role only).
-- ============================================================

create or replace function quiz_period_report(p_period text)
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
    select id, title, window_start from quizzes
    where status = 'published' and window_end < now()
      and (window_start at time zone 'Asia/Dhaka')::date between v_from and v_to
  ),
  rw as (
    select qs.id as quiz_id, u.id as agent_id, u.name, coalesce(u.site_name, '—') as site, u.team_leader_id,
           coalesce(tl.name, 'No Team Lead') as tl_name,
           coalesce(t.status in ('submitted', 'expired'), false) as attempted,
           case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end as pct
    from qs
    cross join lateral quiz_audience(qs.id) as a(aid)
    join users u on u.id = a.aid
    left join users tl on tl.id = u.team_leader_id
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = u.id
  ),
  tt as (
    select (select count(*) from qs)::int as quizzes,
           count(distinct agent_id)::int as agents,
           count(*)::int as slots,
           count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw
  ),
  pq as (
    select qs.id as quiz_id, qs.title, qs.window_start,
           count(*)::int as audience, count(*) filter (where r.attempted)::int as attempted,
           round(avg(r.pct), 1) as avg_attended, round(avg(coalesce(r.pct, 0)), 1) as avg_all
    from qs join rw r on r.quiz_id = qs.id
    group by qs.id, qs.title, qs.window_start
    order by qs.window_start
  ),
  bysite as (
    select site, count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by site order by site
  ),
  bytl as (
    select team_leader_id as tl_id, tl_name, min(site) as site, count(distinct agent_id)::int as agents,
           count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by team_leader_id, tl_name
    order by round(avg(coalesce(pct, 0)), 1) desc, tl_name
  ),
  ba as (
    select agent_id, name, tl_name, site, count(*)::int as slots, count(*) filter (where attempted)::int as attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all
    from rw group by agent_id, name, tl_name, site
  ),
  ma as (
    select name, tl_name, site, (slots - attended) as missed, slots from ba
    where slots > attended order by (slots - attended) desc, name limit 15
  ),
  tp as (
    select name, tl_name, site, attended, slots, avg_all from ba
    where attended > 0 order by avg_all desc, attended desc, name limit 10
  )
  select jsonb_build_object(
    'period', p_period, 'from', v_from, 'to', v_to,
    'totals', (select to_jsonb(tt) from tt),
    'quizzes', coalesce((select jsonb_agg(to_jsonb(pq)) from pq), '[]'::jsonb),
    'by_site', coalesce((select jsonb_agg(to_jsonb(bysite)) from bysite), '[]'::jsonb),
    'by_tl', coalesce((select jsonb_agg(to_jsonb(bytl)) from bytl), '[]'::jsonb),
    'most_missed', coalesce((select jsonb_agg(to_jsonb(ma)) from ma), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(tp)) from tp), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke all on function quiz_period_report(text) from public;
grant execute on function quiz_period_report(text) to authenticated;

-- Who gets the calendar invite for a published quiz.
create or replace function quiz_calendar_targets(p_quiz_id uuid)
returns table(agent_id uuid, agent_name text, agent_email text, tl_id uuid, tl_name text, tl_email text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not can_manage_quizzes() then return; end if;
  return query
  select u.id, u.name, u.email, u.team_leader_id, tl.name, tl.email
  from quiz_audience(p_quiz_id) as a(aid)
  join users u on u.id = a.aid
  left join users tl on tl.id = u.team_leader_id and tl.is_active and tl.account_status = 'active'
  where u.email is not null;
end;
$$;
revoke all on function quiz_calendar_targets(uuid) from public;
grant execute on function quiz_calendar_targets(uuid) to authenticated;

create table if not exists quiz_calendar_events (
  quiz_id uuid not null references quizzes(id) on delete cascade,
  group_key text not null,
  google_event_id text not null,
  organizer_email text not null,
  attendee_count int not null,
  created_at timestamptz not null default now(),
  primary key (quiz_id, group_key)
);
alter table quiz_calendar_events enable row level security;  -- no policies: only the server (service role) reads/writes

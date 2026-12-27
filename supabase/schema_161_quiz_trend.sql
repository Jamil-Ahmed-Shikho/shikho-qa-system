-- schema_161: quiz results, one row per agent per closed quiz, for the day-by-day trend page and
-- the raw data download. Team Lead: their own agents (Team Lead as at the quiz). Manager: agents of
-- the Team Leads in their chain. Quality staff, Executive and quiz managers: everyone.
-- Returns jsonb (not rows) so the API's 1000-row limit cannot silently cut the data.
create or replace function quiz_trend_rows(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_all boolean;
  v jsonb;
begin
  if v_me is null then return null; end if;
  v_all := v_role in ('super_admin', 'qa_manager', 'qa_auditor', 'executive') or can_manage_quizzes();
  if not v_all and v_role not in ('team_lead', 'manager') then return null; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Choose a date range of at most 3 months.'; end if;

  perform quiz_finalize_expired();

  with qs as (
    select id, title, window_start from quizzes
    where status = 'published' and window_end < now()
      and (window_start at time zone 'Asia/Dhaka')::date between p_from and p_to
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', (qs.window_start at time zone 'Asia/Dhaka')::date,
    'quiz', qs.title,
    'start', to_char(qs.window_start at time zone 'Asia/Dhaka', 'HH24:MI'),
    'agent_id', u.id,
    'name', u.name,
    'emp_id', u.emp_id,
    'channel', quiz_channel(a.team_name, a.site_name),
    'tl_id', a.team_leader_id,
    'tl', coalesce(tl.name, 'No Team Lead'),
    'attended', coalesce(t.status in ('submitted', 'expired'), false),
    'score', case when t.status in ('submitted', 'expired') then t.score end,
    'total', case when t.status in ('submitted', 'expired') then t.total end,
    'pct', case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end,
    'seconds', case when t.status in ('submitted', 'expired') then t.time_taken_seconds end
  ) order by qs.window_start, qs.title, u.name), '[]'::jsonb)
  into v
  from qs
  cross join lateral quiz_audience_rows(qs.id) as a
  join users u on u.id = a.agent_id
  left join users tl on tl.id = a.team_leader_id
  left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id
  where v_all
     or (v_role = 'team_lead' and a.team_leader_id = v_me)
     or (v_role = 'manager' and a.team_leader_id in (select manager_chain_ids()));

  return v;
end;
$$;
revoke all on function quiz_trend_rows(date, date) from public, anon;
grant execute on function quiz_trend_rows(date, date) to authenticated;

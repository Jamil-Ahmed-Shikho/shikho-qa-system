-- schema_163: who attended and who did not on one day, including quizzes that are still open
-- (quiz_trend_rows covers closed ones only). Scores only, never answers. Same scope as
-- quiz_trend_rows (schema_161).
create or replace function quiz_day_attendance(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_all boolean;
  v_quizzes jsonb;
  v_rows jsonb;
begin
  if v_me is null then return null; end if;
  v_all := v_role in ('super_admin', 'qa_manager', 'qa_auditor', 'executive') or can_manage_quizzes();
  if not v_all and v_role not in ('team_lead', 'manager') then return null; end if;

  perform quiz_finalize_expired();

  with qs as (
    select id, title, window_start, window_end from quizzes
    where status = 'published' and (window_start at time zone 'Asia/Dhaka')::date = p_date
  ),
  rw as (
    select qs.id as quiz_id, qs.title, qs.window_start, qs.window_end, a.agent_id, u.name, a.team_name, a.site_name,
           a.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name,
           t.status as attempt, t.score, t.total, t.score_percent, t.time_taken_seconds
    from qs
    cross join lateral quiz_audience_rows(qs.id) as a
    join users u on u.id = a.agent_id
    left join users tl on tl.id = a.team_leader_id
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id
    where v_all
       or (v_role = 'team_lead' and a.team_leader_id = v_me)
       or (v_role = 'manager' and a.team_leader_id in (select manager_chain_ids()))
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'agent_id', agent_id,
      'name', name,
      'channel', quiz_channel(team_name, site_name),
      'tl_id', team_leader_id,
      'tl', tl_name,
      'quiz_id', quiz_id,
      'state', case
        when attempt in ('submitted', 'expired') then 'attended'
        when attempt = 'in_progress' then 'taking'
        when window_start > now() then 'not_open'
        when window_end >= now() then 'not_yet'
        else 'absent' end,
      'score', case when attempt in ('submitted', 'expired') then score end,
      'total', case when attempt in ('submitted', 'expired') then total end,
      'pct', case when attempt in ('submitted', 'expired') then coalesce(score_percent, 0) end,
      'seconds', case when attempt in ('submitted', 'expired') then time_taken_seconds end
    ) order by name), '[]'::jsonb),
    (select coalesce(jsonb_agg(jsonb_build_object('id', r.quiz_id, 'title', r.title,
              'starts', to_char(r.window_start at time zone 'Asia/Dhaka', 'HH12:MI AM'),
              'closes', to_char(r.window_end at time zone 'Asia/Dhaka', 'HH12:MI AM'),
              'open', r.window_start <= now() and r.window_end >= now()) order by r.window_start), '[]'::jsonb)
       from (select distinct quiz_id, title, window_start, window_end from rw) r)
  into v_rows, v_quizzes
  from rw;

  return jsonb_build_object('quizzes', v_quizzes, 'rows', v_rows);
end;
$$;
revoke all on function quiz_day_attendance(date) from public, anon;
grant execute on function quiz_day_attendance(date) to authenticated;

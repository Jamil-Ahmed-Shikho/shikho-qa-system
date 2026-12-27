-- schema_162: the questions agents got wrong (or left blank) in closed quizzes, so a Team Lead or
-- Manager can see where their people are weak. Same scope as quiz_trend_rows (schema_161).
-- Missed quizzes are not listed here (there is no paper), and a question marked credit_all is
-- never counted as wrong.
create or replace function quiz_wrong_answers(p_from date, p_to date, p_agent uuid default null, p_tl uuid default null)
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
  ),
  attempts as (
    select t.id, t.agent_id, t.question_ids, t.answers, qs.title, qs.window_start
    from qs
    cross join lateral quiz_audience_rows(qs.id) as a
    join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id and t.status in ('submitted', 'expired')
    where (p_agent is null or a.agent_id = p_agent)
      and (p_tl is null or a.team_leader_id = p_tl)
      and (v_all
        or (v_role = 'team_lead' and a.team_leader_id = v_me)
        or (v_role = 'manager' and a.team_leader_id in (select manager_chain_ids())))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'agent_id', t.agent_id,
    'day', (t.window_start at time zone 'Asia/Dhaka')::date,
    'quiz', t.title,
    'question_id', qq.id,
    'question', qq.question_text,
    'topic', qq.topic,
    'chosen', qq.options[((t.answers ->> qq.id::text)::int) + 1],
    'correct', qq.options[qq.correct_index + 1]
  ) order by t.window_start desc, qq.question_text), '[]'::jsonb)
  into v
  from attempts t
  cross join lateral unnest(t.question_ids) as x(qid)
  join quiz_questions qq on qq.id = x.qid
  where not qq.credit_all
    and ((t.answers ->> qq.id::text) is null or (t.answers ->> qq.id::text)::int <> qq.correct_index);

  return v;
end;
$$;
revoke all on function quiz_wrong_answers(date, date, uuid, uuid) from public, anon;
grant execute on function quiz_wrong_answers(date, date, uuid, uuid) to authenticated;

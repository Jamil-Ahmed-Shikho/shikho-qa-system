-- The result screen needs to say when the answers unlock (the quiz window's end).
-- What the agent sees while taking it: questions and shuffled options, NEVER the correct answer.
create or replace function quiz_attempt_view(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a quiz_attempts%rowtype;
  q quizzes%rowtype;
  v_qs jsonb;
begin
  perform quiz_finalize_expired();
  select * into a from quiz_attempts where id = p_attempt_id and agent_id = current_app_user_id();
  if not found then raise exception 'Attempt not found.'; end if;
  select * into q from quizzes where id = a.quiz_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', qq.id,
    'text', qq.question_text,
    'options', (
      select jsonb_agg(qq.options[(o.val)::int + 1] order by o.ord)
      from jsonb_array_elements_text(a.option_orders -> qq.id::text) with ordinality as o(val, ord)
    ),
    'selected', (
      select (o.ord - 1)::int
      from jsonb_array_elements_text(a.option_orders -> qq.id::text) with ordinality as o(val, ord)
      where (a.answers ->> qq.id::text) is not null and o.val = (a.answers ->> qq.id::text)
      limit 1
    )
  ) order by t.ord), '[]'::jsonb)
  into v_qs
  from unnest(a.question_ids) with ordinality as t(qid, ord)
  join quiz_questions qq on qq.id = t.qid;

  return jsonb_build_object(
    'attempt_id', a.id, 'quiz_id', a.quiz_id, 'title', q.title, 'language', q.language,
    'status', a.status, 'started_at', a.started_at, 'deadline_at', a.deadline_at,
    'server_now', now(), 'window_end', q.window_end, 'total', a.total, 'score', a.score, 'score_percent', a.score_percent,
    'questions', v_qs
  );
end;
$$;
revoke all on function quiz_attempt_view(uuid) from public;
grant execute on function quiz_attempt_view(uuid) to authenticated;

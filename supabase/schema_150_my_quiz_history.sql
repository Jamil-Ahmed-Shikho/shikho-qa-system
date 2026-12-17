-- ============================================================
-- Schema 150 — an agent's own quiz history (last 45 days) for the new frontline home:
-- quiz score boxes (this sales week / last / this month), the last-8-quizzes chart and the
-- recent list with "finished in". Closed quizzes (attended or missed) and any quiz they already
-- submitted. my_quizzes() stays as is (7 days, includes live/upcoming) for the My quizzes page.
-- ============================================================
create or replace function my_quiz_history()
returns table(
  quiz_id uuid, title text, window_start timestamptz, window_end timestamptz,
  state text, attempt_id uuid, score int, total int, score_percent numeric,
  time_seconds int, review_available boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := current_app_user_id();
begin
  if current_app_role() <> 'agent' then return; end if;
  perform quiz_finalize_expired();
  return query
  select q.id, q.title, q.window_start, q.window_end,
    case when a.id is not null and a.status <> 'in_progress' then 'done' else 'missed' end,
    a.id, a.score, a.total, a.score_percent, a.time_taken_seconds,
    (a.id is not null and a.status <> 'in_progress' and now() > q.window_end)
  from quizzes q
  left join quiz_attempts a on a.quiz_id = q.id and a.agent_id = v_me
  where q.status = 'published'
    and q.window_start > now() - interval '45 days'
    and (now() > q.window_end or (a.id is not null and a.status <> 'in_progress'))
    and exists (select 1 from quiz_audience(q.id) x where x = v_me)
  order by q.window_start desc;
end;
$$;
revoke all on function my_quiz_history() from public;
grant execute on function my_quiz_history() to authenticated;

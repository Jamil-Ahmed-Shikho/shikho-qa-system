-- schema_157: "My quizzes" shows live, in-progress and recent (7 days) quizzes plus only the ONE next quiz
-- that is still to open, not the whole week of schedules. Same columns as before. Also cheaper: the
-- audience check runs for at most a handful of candidates instead of every published quiz.
create or replace function my_quizzes()
returns table(
  quiz_id uuid, title text, language text, window_start timestamptz, window_end timestamptz,
  duration_seconds int, question_count int, state text, attempt_id uuid,
  score int, total int, score_percent numeric, review_available boolean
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
  with cand as (
    select z.* from quizzes z
    where z.status = 'published' and z.window_start <= now() and z.window_end > now() - interval '7 days'
    union all
    (select z.* from quizzes z
      where z.status = 'published' and z.window_start > now()
      order by z.window_start limit 6)
  ),
  mine as (
    select c.* from cand c where exists (select 1 from quiz_audience(c.id) x where x = v_me)
  ),
  next_up as (
    select m.id from mine m where m.window_start > now() order by m.window_start limit 1
  )
  select q.id, q.title, q.language, q.window_start, q.window_end, q.duration_seconds, q.question_count,
    case
      when a.id is not null and a.status = 'in_progress' and now() <= a.deadline_at then 'in_progress'
      when a.id is not null then 'done'
      when now() < q.window_start then 'upcoming'
      when now() <= q.window_end then 'live'
      else 'missed'
    end,
    a.id, a.score, a.total, a.score_percent,
    (a.id is not null and a.status <> 'in_progress' and now() > q.window_end)
  from mine q
  left join quiz_attempts a on a.quiz_id = q.id and a.agent_id = v_me
  where q.window_start <= now() or q.id in (select id from next_up)
  order by q.window_start desc;
end;
$$;
revoke all on function my_quizzes() from public;
grant execute on function my_quizzes() to authenticated;

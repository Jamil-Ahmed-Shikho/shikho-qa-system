-- ============================================================
-- schema_153: extend a published quiz's closing time, so agents who were
-- late for a good reason can still take it. One attempt per agent is unchanged.
-- ============================================================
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
  update quizzes set window_end = p_new_end where id = p_quiz_id;
  insert into audit_log (actor_id, action, table_name, record_id, before_data, after_data)
  values (current_app_user_id(), 'quiz.extended', 'quizzes', p_quiz_id,
    jsonb_build_object('window_end', q.window_end),
    jsonb_build_object('window_end', p_new_end, 'reason', btrim(p_reason)));
end;
$$;
revoke all on function extend_quiz_window(uuid, timestamptz, text) from public;
grant execute on function extend_quiz_window(uuid, timestamptz, text) to authenticated;

-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz: archiving a source archives its questions.
-- Apply after schema_165.
--
-- Archiving a source (by hand or on expiry) archives its draft and approved questions, so they
-- leave the approved list and the schedule topics. Re-activating the source puts them back as
-- they were. Past results are not touched. Sources already archived are tidied at the end.
-- ============================================================

-- What the question was before its source was archived; null for anything archived by hand.
alter table quiz_questions add column if not exists status_before_source_archive text
  check (status_before_source_archive is null or status_before_source_archive in ('draft', 'approved'));

create or replace function quiz_question_source_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status <> 'archived' then
    if new.source_id is not null and exists (select 1 from quiz_sources s where s.id = new.source_id and s.status = 'archived') then
      raise exception 'This question''s source is archived. Re-activate the source first.';
    end if;
    new.status_before_source_archive := null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_quiz_question_source_guard on quiz_questions;
create trigger trg_quiz_question_source_guard before update on quiz_questions
  for each row execute function quiz_question_source_guard();

create or replace function quiz_source_archive_questions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_title text;
begin
  if new.status = 'archived' and old.status <> 'archived' then
    -- Don't leave a quiz that is open or coming up with too few questions.
    if new.archived_reason = 'manual' then
      select q.title into v_title from quizzes q
       where q.status = 'published' and q.window_end > now()
         and exists (select 1 from quiz_pool p join quiz_questions x on x.id = p.question_id
                      where p.quiz_id = q.id and x.source_id = new.id and x.status = 'approved')
         and (select count(*) from quiz_pool p join quiz_questions x on x.id = p.question_id
               where p.quiz_id = q.id and x.status = 'approved' and x.source_id is distinct from new.id) < q.question_count
       order by q.window_start limit 1;
      if v_title is not null then
        raise exception 'The quiz "%" would not have enough questions left. Cancel it or move it back to draft first.', v_title;
      end if;
    end if;
    update quiz_questions set status_before_source_archive = status, status = 'archived'
     where source_id = new.id and status in ('draft', 'approved');
  elsif old.status = 'archived' and new.status <> 'archived' then
    update quiz_questions set status = status_before_source_archive
     where source_id = new.id and status = 'archived' and status_before_source_archive is not null;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_quiz_source_archive_questions on quiz_sources;
create trigger trg_quiz_source_archive_questions after update of status on quiz_sources
  for each row execute function quiz_source_archive_questions();

-- Sources archived before this rule existed.
update quiz_questions qq set status_before_source_archive = qq.status, status = 'archived'
  from quiz_sources s
 where s.id = qq.source_id and s.status = 'archived' and qq.status in ('draft', 'approved');

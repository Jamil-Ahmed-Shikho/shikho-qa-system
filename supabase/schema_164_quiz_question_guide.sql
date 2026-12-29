-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz: question writing guide
-- Apply after schema_143.
--
-- The quiz team's own rules for how AI should write questions. Every save adds a row;
-- the newest row is the one in use, older ones stay as history.
-- ============================================================

create table if not exists quiz_question_guides (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(body) <= 6000),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_quiz_question_guides_created on quiz_question_guides(created_at desc);

alter table quiz_question_guides enable row level security;

drop policy if exists quiz_question_guides_select on quiz_question_guides;
create policy quiz_question_guides_select on quiz_question_guides
  for select to authenticated using (can_manage_quizzes());

drop policy if exists quiz_question_guides_insert on quiz_question_guides;
create policy quiz_question_guides_insert on quiz_question_guides
  for insert to authenticated with check (can_manage_quizzes() and created_by = current_app_user_id());

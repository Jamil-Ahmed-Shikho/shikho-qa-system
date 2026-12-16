-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz module, Phase 1 (2026-12-16)
--
-- Replaces the separate "shikhoelearning" portal for frontline quizzes.
-- Phase 1 = the core: question bank, quizzes with a live window, assignment
-- by team/site/TL/agent, a server-enforced 5-minute timer, and per-agent
-- question mixing so agents under the same TL get as few shared questions
-- as the pool allows. Leaderboard, badges, source library, AI generation and
-- reports are later phases and are NOT built here.
--
-- Decisions confirmed by Jamil (2026-12-15/16):
--  * One attempt per agent. They may START any time inside the window and
--    always get the full duration (a 10:14 start finishes at 10:19).
--  * Missing the window = Absent, score 0 (no attempt row; reports compute it).
--  * Score and badge show straight away; the answer review unlocks only once
--    the window has closed, so late starters can't see answers early.
--  * Mix with minimal overlap per Team Lead, not strictly unique.
--  * Super Admin / QA Manager manage quizzes; a per-user switch
--    (users.can_manage_quizzes) extends that to named people (Musa Ahmed,
--    Sabiha Afrin Dristy, set below).
--
-- SECURITY SHAPE: agents never read quiz_questions or quiz_attempts directly
-- (correct answers live in quiz_questions). They go through the functions
-- below, which return a question WITHOUT its correct answer until the review
-- is unlocked. No table has an agent-facing policy and no attempt table has a
-- write policy for anyone — every attempt write is a function.
-- ============================================================

alter table users add column if not exists can_manage_quizzes boolean not null default false;

-- ------------------------------------------------------------
-- Who may manage quizzes
-- ------------------------------------------------------------
create or replace function can_manage_quizzes()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from users u
    where u.auth_id = auth.uid()
      and u.is_active
      and (u.role in ('super_admin', 'qa_manager') or u.can_manage_quizzes)
  );
$$;

revoke all on function can_manage_quizzes() from public;
grant execute on function can_manage_quizzes() to authenticated;

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------
create table quiz_questions (
  id uuid primary key default gen_random_uuid(),
  question_text text not null check (char_length(btrim(question_text)) between 3 and 600),
  options text[] not null check (coalesce(array_length(options, 1), 0) between 2 and 6),
  correct_index int not null,
  explanation text check (explanation is null or char_length(explanation) <= 600),
  language text not null default 'en' check (language in ('bn', 'en')),
  topic text check (topic is null or char_length(topic) <= 100),
  source_ref text check (source_ref is null or char_length(source_ref) <= 300),
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  created_by uuid references users(id),
  approved_by uuid references users(id),
  created_at timestamptz not null default now(),
  constraint quiz_questions_correct_in_range
    check (correct_index >= 0 and correct_index < coalesce(array_length(options, 1), 0))
);

create table quizzes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  language text not null default 'en' check (language in ('bn', 'en')),
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
  -- Audience. agent_ids non-empty = exactly those agents (filters ignored);
  -- otherwise team (all_teams or team_names) AND site AND Team Lead filters, each empty = everyone.
  all_teams boolean not null default true,
  team_names text[] not null default '{}',
  site_names text[] not null default '{}',
  team_leader_ids uuid[] not null default '{}',
  agent_ids uuid[] not null default '{}',
  include_ojt boolean not null default false,
  window_start timestamptz not null,
  window_end timestamptz not null,
  duration_seconds int not null default 300 check (duration_seconds between 60 and 3600),
  question_count int not null default 10 check (question_count between 1 and 50),
  created_by uuid references users(id),
  published_by uuid references users(id),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint quizzes_window_order check (window_end > window_start),
  constraint quizzes_has_audience check (
    all_teams or cardinality(team_names) > 0 or cardinality(agent_ids) > 0
  )
);

create table quiz_pool (
  quiz_id uuid not null references quizzes(id) on delete cascade,
  question_id uuid not null references quiz_questions(id),
  primary key (quiz_id, question_id)
);
create index idx_quiz_pool_question on quiz_pool(question_id);

create table quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references quizzes(id),
  agent_id uuid not null references users(id),
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  question_ids uuid[] not null,                 -- the agent's own questions, in the order shown
  option_orders jsonb not null,                 -- question id -> shuffled list of ORIGINAL option indexes
  answers jsonb not null default '{}'::jsonb,   -- question id -> chosen ORIGINAL option index
  score int,
  total int not null,
  score_percent numeric,
  time_taken_seconds int,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'expired')),
  unique (quiz_id, agent_id)
);
create index idx_quiz_attempts_agent on quiz_attempts(agent_id);

-- ------------------------------------------------------------
-- RLS — managers read/write the content; Team Lead / Manager can READ
-- attempts for their own people (reports come in a later phase).
-- Agents get nothing directly (see the header).
-- ------------------------------------------------------------
alter table quiz_questions enable row level security;
alter table quizzes        enable row level security;
alter table quiz_pool      enable row level security;
alter table quiz_attempts  enable row level security;

create policy quiz_questions_manage on quiz_questions for all to authenticated
  using (can_manage_quizzes()) with check (can_manage_quizzes());

create policy quizzes_select_manage on quizzes for select to authenticated
  using (can_manage_quizzes());
create policy quizzes_insert_manage on quizzes for insert to authenticated
  with check (can_manage_quizzes() and status = 'draft');
create policy quizzes_update_draft on quizzes for update to authenticated
  using (can_manage_quizzes() and status = 'draft')
  with check (can_manage_quizzes() and status = 'draft');
create policy quizzes_delete_draft on quizzes for delete to authenticated
  using (can_manage_quizzes() and status = 'draft');

create policy quiz_pool_select_manage on quiz_pool for select to authenticated
  using (can_manage_quizzes());
create policy quiz_pool_insert_draft on quiz_pool for insert to authenticated
  with check (can_manage_quizzes() and exists (select 1 from quizzes q where q.id = quiz_id and q.status = 'draft'));
create policy quiz_pool_delete_draft on quiz_pool for delete to authenticated
  using (can_manage_quizzes() and exists (select 1 from quizzes q where q.id = quiz_id and q.status = 'draft'));

create policy quiz_attempts_select_manage on quiz_attempts for select to authenticated
  using (can_manage_quizzes());
create policy quiz_attempts_select_team_lead on quiz_attempts for select to authenticated
  using (current_app_role() = 'team_lead' and agent_id in (select team_agent_ids()));
create policy quiz_attempts_select_manager on quiz_attempts for select to authenticated
  using (current_app_role() = 'manager' and agent_id in (select manager_chain_ids()));

-- ------------------------------------------------------------
-- Guards
-- ------------------------------------------------------------
create or replace function quiz_questions_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.question_text is distinct from old.question_text
      or new.options is distinct from old.options
      or new.correct_index is distinct from old.correct_index)
     and exists (
       select 1 from quiz_pool p join quizzes q on q.id = p.quiz_id
       where p.question_id = old.id and q.status <> 'draft'
     ) then
    raise exception 'This question is already used in a published quiz, so its text and answers are frozen. Archive it and add a corrected copy instead.';
  end if;
  if new.status = 'approved' and old.status <> 'approved' then
    new.approved_by := current_app_user_id();
  end if;
  return new;
end;
$$;
create trigger trg_quiz_questions_guard before update on quiz_questions
  for each row execute function quiz_questions_guard();

create or replace function quiz_pool_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from quiz_questions where id = new.question_id and status = 'approved') then
    raise exception 'Only approved questions can be added to a quiz.';
  end if;
  return new;
end;
$$;
create trigger trg_quiz_pool_guard before insert on quiz_pool
  for each row execute function quiz_pool_guard();

-- ------------------------------------------------------------
-- Audience — internal only (not granted to anyone; the definer functions use it)
-- Only agents with a real, activated login count: a profile-only agent can't
-- take a quiz, so counting them would make everyone look absent.
-- ------------------------------------------------------------
create or replace function quiz_audience(p_quiz_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id
  from users u
  join quizzes q on q.id = p_quiz_id
  where u.role = 'agent'
    and u.is_active
    and u.account_status = 'active'
    and u.employment_stage = any (case when q.include_ojt then array['active', 'ojt', 're_training'] else array['active'] end)
    and (
      (cardinality(q.agent_ids) > 0 and u.id = any (q.agent_ids))
      or (
        cardinality(q.agent_ids) = 0
        and (q.all_teams or u.team_name = any (q.team_names))
        and (cardinality(q.site_names) = 0 or u.site_name = any (q.site_names))
        and (cardinality(q.team_leader_ids) = 0 or u.team_leader_id = any (q.team_leader_ids))
      )
    );
$$;
revoke all on function quiz_audience(uuid) from public;
revoke all on function quiz_audience(uuid) from authenticated;

create or replace function quiz_audience_count(p_quiz_id uuid)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not can_manage_quizzes() then return 0; end if;
  return (select count(*)::int from quiz_audience(p_quiz_id));
end;
$$;
revoke all on function quiz_audience_count(uuid) from public;
grant execute on function quiz_audience_count(uuid) to authenticated;

-- ------------------------------------------------------------
-- Manager actions
-- ------------------------------------------------------------
create or replace function publish_quiz(p_quiz_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q quizzes%rowtype;
  v_pool int;
  v_audience int;
begin
  if not can_manage_quizzes() then raise exception 'You don''t have permission to publish quizzes.'; end if;
  select * into q from quizzes where id = p_quiz_id;
  if not found then raise exception 'Quiz not found.'; end if;
  if q.status <> 'draft' then raise exception 'This quiz is already published or cancelled.'; end if;
  if q.window_end <= now() then raise exception 'The quiz window must end in the future.'; end if;

  select count(*) into v_pool from quiz_pool p join quiz_questions qq on qq.id = p.question_id
   where p.quiz_id = p_quiz_id and qq.status = 'approved';
  if v_pool < q.question_count then
    raise exception 'Add at least % approved questions to the pool (it has %).', q.question_count, v_pool;
  end if;

  select count(*) into v_audience from quiz_audience(p_quiz_id);
  if v_audience = 0 then
    raise exception 'No agents match this audience (only agents with an activated login are counted).';
  end if;

  update quizzes set status = 'published', published_by = current_app_user_id(), published_at = now()
   where id = p_quiz_id;
  return jsonb_build_object('audience', v_audience, 'pool', v_pool);
end;
$$;
revoke all on function publish_quiz(uuid) from public;
grant execute on function publish_quiz(uuid) to authenticated;

create or replace function cancel_quiz(p_quiz_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not can_manage_quizzes() then raise exception 'You don''t have permission to cancel quizzes.'; end if;
  update quizzes set status = 'cancelled', cancelled_at = now()
   where id = p_quiz_id and status = 'published';
  if not found then raise exception 'Only a published quiz can be cancelled (delete a draft instead).'; end if;
end;
$$;
revoke all on function cancel_quiz(uuid) from public;
grant execute on function cancel_quiz(uuid) to authenticated;

create or replace function set_quiz_manager(p_user_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change who manages quizzes.';
  end if;
  update users set can_manage_quizzes = p_on where id = p_user_id and role <> 'agent';
  if not found then raise exception 'That person can''t be given quiz access.'; end if;
end;
$$;
revoke all on function set_quiz_manager(uuid, boolean) from public;
grant execute on function set_quiz_manager(uuid, boolean) to authenticated;

create or replace function quiz_summary(p_quiz_id uuid)
returns table(audience int, started int, completed int, avg_percent numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not can_manage_quizzes() then return; end if;
  return query
  select
    (select count(*)::int from quiz_audience(p_quiz_id)),
    (select count(*)::int from quiz_attempts a where a.quiz_id = p_quiz_id),
    (select count(*)::int from quiz_attempts a where a.quiz_id = p_quiz_id and a.status <> 'in_progress'),
    (select round(avg(a.score_percent), 1) from quiz_attempts a where a.quiz_id = p_quiz_id and a.status <> 'in_progress');
end;
$$;
revoke all on function quiz_summary(uuid) from public;
grant execute on function quiz_summary(uuid) to authenticated;

-- ------------------------------------------------------------
-- Attempt lifecycle (agent-facing)
-- ------------------------------------------------------------

-- Score and close one attempt. Internal.
create or replace function quiz_finalize_attempt(p_attempt_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a quiz_attempts%rowtype;
  v_score int;
  v_end timestamptz;
begin
  select * into a from quiz_attempts where id = p_attempt_id for update;
  if not found or a.status <> 'in_progress' then return; end if;

  select count(*)::int into v_score
  from unnest(a.question_ids) as t(qid)
  join quiz_questions qq on qq.id = t.qid
  where (a.answers ->> (t.qid)::text) is not null
    and (a.answers ->> (t.qid)::text)::int = qq.correct_index;

  v_end := least(now(), a.deadline_at);
  update quiz_attempts set
    status = p_status,
    submitted_at = v_end,
    score = v_score,
    score_percent = round(100.0 * v_score / nullif(a.total, 0), 1),
    time_taken_seconds = greatest(0, round(extract(epoch from (v_end - a.started_at)))::int)
  where id = p_attempt_id;
end;
$$;
revoke all on function quiz_finalize_attempt(uuid, text) from public;
revoke all on function quiz_finalize_attempt(uuid, text) from authenticated;

-- Close every attempt whose time ran out (5 s of network grace). Safe for anyone to trigger.
create or replace function quiz_finalize_expired()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  for r in select id from quiz_attempts where status = 'in_progress' and deadline_at + interval '5 seconds' < now() loop
    perform quiz_finalize_attempt(r.id, 'expired');
  end loop;
end;
$$;
revoke all on function quiz_finalize_expired() from public;
grant execute on function quiz_finalize_expired() to authenticated;

create or replace function start_quiz_attempt(p_quiz_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := current_app_user_id();
  v_tl uuid;
  q quizzes%rowtype;
  a quiz_attempts%rowtype;
  v_ids uuid[];
  v_orders jsonb;
  v_id uuid;
begin
  if current_app_role() <> 'agent' then raise exception 'Only agents take quizzes.'; end if;
  select * into q from quizzes where id = p_quiz_id and status = 'published';
  if not found then raise exception 'This quiz isn''t available.'; end if;
  if not exists (select 1 from quiz_audience(p_quiz_id) x where x = v_me) then
    raise exception 'This quiz isn''t assigned to you.';
  end if;

  -- Resume an attempt still inside its own time; never allow a second one.
  select * into a from quiz_attempts where quiz_id = p_quiz_id and agent_id = v_me;
  if found then
    if a.status = 'in_progress' and now() <= a.deadline_at then return a.id; end if;
    raise exception 'You have already taken this quiz.';
  end if;

  if now() < q.window_start then raise exception 'This quiz hasn''t opened yet.'; end if;
  if now() > q.window_end then raise exception 'This quiz window has closed.'; end if;

  select team_leader_id into v_tl from users where id = v_me;
  -- Serialize per (quiz, Team Lead) so two agents starting together don't both take the same "least used" set.
  perform pg_advisory_xact_lock(hashtextextended(p_quiz_id::text || coalesce(v_tl::text, 'none'), 0));

  -- Pick the question_count approved questions that this Team Lead's agents have been given least so far (random among ties).
  select coalesce(array_agg(t.qid order by random()), '{}') into v_ids
  from (
    select p.question_id as qid
    from quiz_pool p
    join quiz_questions qq on qq.id = p.question_id and qq.status = 'approved'
    left join quiz_attempts qa
      on qa.quiz_id = p.quiz_id
     and p.question_id = any (qa.question_ids)
     and qa.agent_id in (select id from users where team_leader_id is not distinct from v_tl)
    where p.quiz_id = p_quiz_id
    group by p.question_id
    order by count(qa.id), random()
    limit q.question_count
  ) t;

  if cardinality(v_ids) = 0 then raise exception 'This quiz has no questions yet.'; end if;

  select jsonb_object_agg(
           qq.id::text,
           (select to_jsonb(array_agg(i order by random())) from generate_series(0, array_length(qq.options, 1) - 1) i)
         )
    into v_orders
  from quiz_questions qq where qq.id = any (v_ids);

  insert into quiz_attempts (quiz_id, agent_id, deadline_at, question_ids, option_orders, total)
  values (p_quiz_id, v_me, now() + make_interval(secs => q.duration_seconds), v_ids, v_orders, cardinality(v_ids))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function start_quiz_attempt(uuid) from public;
grant execute on function start_quiz_attempt(uuid) to authenticated;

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
    'server_now', now(), 'total', a.total, 'score', a.score, 'score_percent', a.score_percent,
    'questions', v_qs
  );
end;
$$;
revoke all on function quiz_attempt_view(uuid) from public;
grant execute on function quiz_attempt_view(uuid) to authenticated;

-- Save one answer as it is clicked, so a dropped connection or the timer running out still keeps what was answered.
create or replace function save_quiz_answer(p_attempt_id uuid, p_question_id uuid, p_display_index int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a quiz_attempts%rowtype;
  v_original text;
begin
  select * into a from quiz_attempts where id = p_attempt_id and agent_id = current_app_user_id() for update;
  if not found then raise exception 'Attempt not found.'; end if;
  if a.status <> 'in_progress' or now() > a.deadline_at + interval '3 seconds' then
    raise exception 'Time is up.';
  end if;
  if not (p_question_id = any (a.question_ids)) then raise exception 'That question isn''t part of your quiz.'; end if;
  v_original := a.option_orders -> p_question_id::text ->> p_display_index;
  if v_original is null then raise exception 'That option doesn''t exist.'; end if;
  update quiz_attempts
     set answers = answers || jsonb_build_object(p_question_id::text, v_original::int)
   where id = p_attempt_id;
end;
$$;
revoke all on function save_quiz_answer(uuid, uuid, int) from public;
grant execute on function save_quiz_answer(uuid, uuid, int) to authenticated;

create or replace function submit_quiz_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a quiz_attempts%rowtype;
begin
  select * into a from quiz_attempts where id = p_attempt_id and agent_id = current_app_user_id();
  if not found then raise exception 'Attempt not found.'; end if;
  if a.status = 'in_progress' then
    perform quiz_finalize_attempt(p_attempt_id, case when now() > a.deadline_at + interval '3 seconds' then 'expired' else 'submitted' end);
    select * into a from quiz_attempts where id = p_attempt_id;
  end if;
  return jsonb_build_object('score', a.score, 'total', a.total, 'score_percent', a.score_percent, 'status', a.status);
end;
$$;
revoke all on function submit_quiz_attempt(uuid) from public;
grant execute on function submit_quiz_attempt(uuid) to authenticated;

-- The agent's own list: live, upcoming, in progress, done, missed (last 7 days).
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
  from quizzes q
  left join quiz_attempts a on a.quiz_id = q.id and a.agent_id = v_me
  where q.status = 'published'
    and q.window_end > now() - interval '7 days'
    and exists (select 1 from quiz_audience(q.id) x where x = v_me)
  order by q.window_start desc;
end;
$$;
revoke all on function my_quizzes() from public;
grant execute on function my_quizzes() to authenticated;

-- Answer review — only after the quiz window has closed, so late starters can't see answers early.
create or replace function quiz_attempt_review(p_attempt_id uuid)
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
  if a.status = 'in_progress' then raise exception 'Finish the quiz first.'; end if;
  if now() <= q.window_end then
    raise exception 'The answer review opens once the quiz window closes.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', qq.id,
    'text', qq.question_text,
    'explanation', qq.explanation,
    'options', (
      select jsonb_agg(qq.options[(o.val)::int + 1] order by o.ord)
      from jsonb_array_elements_text(a.option_orders -> qq.id::text) with ordinality as o(val, ord)
    ),
    'selected', (
      select (o.ord - 1)::int
      from jsonb_array_elements_text(a.option_orders -> qq.id::text) with ordinality as o(val, ord)
      where (a.answers ->> qq.id::text) is not null and o.val = (a.answers ->> qq.id::text)
      limit 1
    ),
    'correct', (
      select (o.ord - 1)::int
      from jsonb_array_elements_text(a.option_orders -> qq.id::text) with ordinality as o(val, ord)
      where o.val = qq.correct_index::text
      limit 1
    )
  ) order by t.ord), '[]'::jsonb)
  into v_qs
  from unnest(a.question_ids) with ordinality as t(qid, ord)
  join quiz_questions qq on qq.id = t.qid;

  return jsonb_build_object(
    'title', q.title, 'score', a.score, 'total', a.total, 'score_percent', a.score_percent, 'questions', v_qs
  );
end;
$$;
revoke all on function quiz_attempt_review(uuid) from public;
grant execute on function quiz_attempt_review(uuid) to authenticated;

-- ------------------------------------------------------------
-- First quiz managers (besides Super Admin / Deputy Manager, who always can)
-- ------------------------------------------------------------
update users set can_manage_quizzes = true
 where role = 'qa_auditor' and is_active and name in ('Musa Ahmed', 'Sabiha Afrin Dristy');

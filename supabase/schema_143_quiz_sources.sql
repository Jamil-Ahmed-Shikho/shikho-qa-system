-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz, Phase 3: Source Library + mistake digest
-- Apply after schema_142.
--
-- A SOURCE is the material questions are made from: an uploaded PDF (text extracted), pasted
-- plain text (e.g. a WhatsApp post), a script, or a "mistake digest" built from failed rubric
-- parameters. Flow: draft (just uploaded) -> reviewed/cleaned by a person -> active -> archived
-- (by hand, or automatically once its valid-until date has passed).
-- Originals are kept in the private storage bucket 'quiz-sources'; the cleaned text lives here.
-- ============================================================

create table if not exists quiz_sources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 150),
  kind text not null check (kind in ('pdf', 'text', 'mistakes')),
  topic text check (topic is null or char_length(topic) <= 100),
  tags text[] not null default '{}',
  body_text text not null default '' check (char_length(body_text) <= 120000),
  content_hash text,
  original_path text,
  original_name text,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  archived_reason text check (archived_reason is null or archived_reason in ('manual', 'expired')),
  valid_until date,
  created_by uuid references users(id),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_quiz_sources_status on quiz_sources(status);
create index if not exists idx_quiz_sources_hash on quiz_sources(content_hash);

alter table quiz_questions add column if not exists source_id uuid references quiz_sources(id);
create index if not exists idx_quiz_questions_source on quiz_questions(source_id);

alter table quiz_sources enable row level security;
drop policy if exists quiz_sources_manage on quiz_sources;
create policy quiz_sources_manage on quiz_sources
  for all to authenticated
  using (can_manage_quizzes()) with check (can_manage_quizzes());

-- Private bucket for the original files. No storage policies: only the server (service role) touches it.
insert into storage.buckets (id, name, public) values ('quiz-sources', 'quiz-sources', false)
on conflict (id) do nothing;

-- Whitespace/case-normalised fingerprint, to catch the same material uploaded twice.
create or replace function quiz_source_hash(p_text text)
returns text language sql immutable as $$
  select md5(lower(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g')));
$$;

create or replace function quiz_sources_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.content_hash := quiz_source_hash(new.body_text);
  if new.status = 'active' and old.status <> 'active' then
    if char_length(btrim(new.body_text)) < 100 then
      raise exception 'The source text is too short to make questions from (100 characters minimum).';
    end if;
    if exists (select 1 from quiz_sources s where s.id <> new.id and s.status = 'active' and s.content_hash = new.content_hash) then
      raise exception 'An active source with identical text already exists. Archive that one or change this text.';
    end if;
    new.reviewed_by := current_app_user_id();
    new.reviewed_at := now();
    new.archived_reason := null;
  end if;
  if new.status = 'archived' and old.status <> 'archived' and new.archived_reason is null then
    new.archived_reason := 'manual';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_quiz_sources_touch on quiz_sources;
create trigger trg_quiz_sources_touch before update on quiz_sources
  for each row execute function quiz_sources_touch();

create or replace function quiz_sources_hash_insert()
returns trigger language plpgsql as $$
begin
  new.content_hash := quiz_source_hash(new.body_text);
  return new;
end;
$$;
drop trigger if exists trg_quiz_sources_hash_insert on quiz_sources;
create trigger trg_quiz_sources_hash_insert before insert on quiz_sources
  for each row execute function quiz_sources_hash_insert();

-- Archive sources whose valid-until date (Dhaka) has passed, and the draft/approved questions made
-- from them — except questions already in a published quiz (those stay, so a live quiz is never
-- changed underneath agents). Called whenever a manager opens the library.
create or replace function expire_quiz_sources()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_ids uuid[]; v_n int;
begin
  if not can_manage_quizzes() then return 0; end if;
  select coalesce(array_agg(id), '{}') into v_ids from quiz_sources
   where status = 'active' and valid_until is not null
     and valid_until < (now() at time zone 'Asia/Dhaka')::date;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n = 0 then return 0; end if;
  update quiz_sources set status = 'archived', archived_reason = 'expired' where id = any (v_ids);
  update quiz_questions qq set status = 'archived'
   where qq.source_id = any (v_ids) and qq.status in ('draft', 'approved')
     and not exists (select 1 from quiz_pool p join quizzes q on q.id = p.quiz_id where p.question_id = qq.id and q.status <> 'draft');
  return v_n;
end;
$$;
revoke all on function expire_quiz_sources() from public;
grant execute on function expire_quiz_sources() to authenticated;

-- ------------------------------------------------------------
-- Mistake digest: which rubric parameters agents failed most, with the Sales Coach's remarks.
-- Returns raw remarks WITH the agent's name so the app can strip names before anything is stored
-- or sent to an AI. Managers only.
-- ------------------------------------------------------------
create or replace function quiz_mistake_digest(p_days int, p_team text default null)
returns table(
  parameter_id uuid, parameter_name text, category_name text, rubric_name text,
  fails int, scored int, remarks jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_to timestamptz := now();
  v_from timestamptz;
begin
  if not can_manage_quizzes() then return; end if;
  if p_days not in (1, 7, 30) then raise exception 'Choose 1, 7 or 30 days.'; end if;
  v_from := ((now() at time zone 'Asia/Dhaka')::date - (p_days - 1))::timestamp at time zone 'Asia/Dhaka';

  return query
  with base as (
    select r.parameter_id, r.passed, r.feedback, u.name as agent_name
    from audit_parameter_results r
    join audits a on a.id = r.audit_id
    join users u on u.id = a.agent_id
    where a.status = 'submitted' and a.check_mode = 'audit'
      and a.submitted_at >= v_from and a.submitted_at <= v_to
      and (p_team is null or u.team_name = p_team)
  )
  select p.id, p.name, c.name, ru.name,
         (count(*) filter (where not b.passed))::int,
         count(*)::int,
         coalesce((
           select jsonb_agg(jsonb_build_object('text', x.feedback, 'agent', x.agent_name))
           from (select b2.feedback, b2.agent_name from base b2
                  where b2.parameter_id = p.id and not b2.passed and b2.feedback is not null and btrim(b2.feedback) <> ''
                  limit 12) x
         ), '[]'::jsonb)
  from base b
  join rubric_parameters p on p.id = b.parameter_id
  join rubric_categories c on c.id = p.category_id
  join rubrics ru on ru.id = c.rubric_id
  group by p.id, p.name, c.name, ru.name
  having count(*) filter (where not b.passed) > 0
  order by count(*) filter (where not b.passed) desc, p.name
  limit 10;
end;
$$;
revoke all on function quiz_mistake_digest(int, text) from public;
grant execute on function quiz_mistake_digest(int, text) to authenticated;

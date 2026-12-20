-- ============================================================
-- SHIKHO QA SYSTEM — Call Library, part one (schema_154). Apply after 153.
--
-- A clip is only a POINTER into a CRM recording: the call, a start and end
-- second, and tags. No audio is stored. A clip is "live" for 60 days from the
-- CALL date (the CRM keeps recordings about 2 months), or until its recording
-- is found missing, or a coach removes it.
--
-- The recording filename must never reach a browser (the recording host does
-- not ask for a password), so these tables have RLS on and NO policies:
-- the server writes with the service role after its own role check, and reads
-- for users go through the security definer functions below.
-- ============================================================

create table library_clips (
  id uuid primary key default gen_random_uuid(),
  crm_call_id text not null,
  crm_lead_id text not null,
  agent_id uuid not null references users(id),
  team_name text not null,
  rubric_id uuid not null references rubrics(id),
  call_started_at timestamptz not null,
  recording_file text not null,
  bytes_per_second int not null check (bytes_per_second > 0),
  data_offset int not null default 0 check (data_offset >= 0),
  start_seconds int not null check (start_seconds >= 0),
  end_seconds int not null,
  class_label text check (class_label is null or char_length(class_label) <= 20),
  course_label text check (course_label is null or char_length(course_label) <= 200),
  note text not null check (char_length(btrim(note)) between 1 and 300),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  missing_since timestamptz,
  removed_at timestamptz,
  removed_by uuid references users(id),
  constraint library_clips_length check (end_seconds - start_seconds between 5 and 300)
);
create index library_clips_call_started on library_clips (call_started_at);
create index library_clips_call on library_clips (crm_call_id);

create table library_clip_parameters (
  clip_id uuid not null references library_clips(id) on delete cascade,
  parameter_id uuid not null references rubric_parameters(id),
  name text not null,
  primary key (clip_id, parameter_id)
);

-- One row per person per clip — never one per play.
create table library_clip_listens (
  clip_id uuid not null references library_clips(id) on delete cascade,
  user_id uuid not null references users(id),
  seconds_heard int not null default 0,
  listened boolean not null default false,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (clip_id, user_id)
);

alter table library_clips enable row level security;
alter table library_clip_parameters enable row level security;
alter table library_clip_listens enable row level security;

create or replace function library_list()
returns table (
  id uuid, agent_id uuid, agent_name text, team_name text, call_started_at timestamptz,
  start_seconds int, end_seconds int, class_label text, course_label text, note text,
  added_by uuid, added_by_name text, created_at timestamptz, parameters text[],
  listened boolean, mine_heard int
)
language sql stable security definer set search_path = public
as $$
  select c.id, c.agent_id, a.name, c.team_name, c.call_started_at,
         c.start_seconds, c.end_seconds, c.class_label, c.course_label, c.note,
         c.added_by, b.name, c.created_at,
         coalesce((select array_agg(p.name order by p.name) from library_clip_parameters p where p.clip_id = c.id), '{}'),
         coalesce(l.listened, false), coalesce(l.seconds_heard, 0)
  from library_clips c
  join users a on a.id = c.agent_id
  join users b on b.id = c.added_by
  left join library_clip_listens l on l.clip_id = c.id and l.user_id = current_app_user_id()
  where exists (select 1 from users me where me.auth_id = auth.uid() and me.is_active)
    and c.removed_at is null and c.missing_since is null
    and c.call_started_at > now() - interval '60 days'
  order by c.call_started_at desc, c.created_at desc
$$;

-- "Listened" = at least half of the clip heard (Jamil). Only ever grows.
create or replace function library_log_listen(p_clip_id uuid, p_seconds int)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := current_app_user_id();
  len int;
  heard int;
  done boolean;
begin
  if me is null then return false; end if;
  select end_seconds - start_seconds into len from library_clips where id = p_clip_id and removed_at is null;
  if len is null then return false; end if;
  heard := least(greatest(coalesce(p_seconds, 0), 0), len);
  insert into library_clip_listens as l (clip_id, user_id, seconds_heard, listened)
  values (p_clip_id, me, heard, heard * 2 >= len)
  on conflict (clip_id, user_id) do update
    set seconds_heard = greatest(l.seconds_heard, excluded.seconds_heard),
        listened = l.listened or excluded.listened,
        last_at = now()
  returning l.listened into done;
  return done;
end $$;

-- Course names sold recently, for the coach's course picker.
create or replace function library_courses()
returns table (course_name text, sold_7d int, sold_90d int)
language sql stable security definer set search_path = public
as $$
  select t.course_name,
         count(*) filter (where t.purchase_created_at > now() - interval '7 days')::int,
         count(*)::int
  from agent_revenue_transactions t
  where current_app_role() in ('super_admin', 'qa_manager', 'qa_auditor')
    and t.course_name is not null
    and t.purchase_created_at > now() - interval '90 days'
  group by t.course_name
$$;

revoke all on function library_list() from public;
revoke all on function library_log_listen(uuid, int) from public;
revoke all on function library_courses() from public;
grant execute on function library_list() to authenticated;
grant execute on function library_log_listen(uuid, int) to authenticated;
grant execute on function library_courses() to authenticated;

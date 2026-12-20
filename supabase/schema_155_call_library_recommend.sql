-- ============================================================
-- SHIKHO QA SYSTEM — Call Library, part two (schema_155). Apply after 154.
-- Recommendations from a coach or Team Lead, and a one-tap "Useful".
-- As in 154: RLS on, no policies; the server writes after its own role check.
-- library_list() gains three columns (older code ignores them).
-- ============================================================

create table library_recommendations (
  clip_id uuid not null references library_clips(id) on delete cascade,
  agent_id uuid not null references users(id),
  recommended_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  primary key (clip_id, agent_id, recommended_by)
);
create index library_recommendations_agent on library_recommendations (agent_id);

create table library_clip_useful (
  clip_id uuid not null references library_clips(id) on delete cascade,
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  primary key (clip_id, user_id)
);

alter table library_recommendations enable row level security;
alter table library_clip_useful enable row level security;

alter table notifications drop constraint notifications_type_check;
alter table notifications add constraint notifications_type_check check (type in (
  'audit_submitted', 'audit_red_fatal', 'calibration_scheduled', 'review_request_landed', 'library_recommended'
));

drop function library_list();
create function library_list()
returns table (
  id uuid, agent_id uuid, agent_name text, team_name text, call_started_at timestamptz,
  start_seconds int, end_seconds int, class_label text, course_label text, note text,
  added_by uuid, added_by_name text, created_at timestamptz, parameters text[],
  listened boolean, mine_heard int, useful_count int, mine_useful boolean, recommended_by text[]
)
language sql stable security definer set search_path = public
as $$
  select c.id, c.agent_id, a.name, c.team_name, c.call_started_at,
         c.start_seconds, c.end_seconds, c.class_label, c.course_label, c.note,
         c.added_by, b.name, c.created_at,
         coalesce((select array_agg(p.name order by p.name) from library_clip_parameters p where p.clip_id = c.id), '{}'),
         coalesce(l.listened, false), coalesce(l.seconds_heard, 0),
         (select count(*)::int from library_clip_useful u where u.clip_id = c.id),
         exists (select 1 from library_clip_useful u where u.clip_id = c.id and u.user_id = current_app_user_id()),
         coalesce((select array_agg(w.name order by r.created_at) from library_recommendations r
                   join users w on w.id = r.recommended_by
                   where r.clip_id = c.id and r.agent_id = current_app_user_id()), '{}')
  from library_clips c
  join users a on a.id = c.agent_id
  join users b on b.id = c.added_by
  left join library_clip_listens l on l.clip_id = c.id and l.user_id = current_app_user_id()
  where exists (select 1 from users me where me.auth_id = auth.uid() and me.is_active)
    and c.removed_at is null and c.missing_since is null
    and c.call_started_at > now() - interval '60 days'
  order by c.call_started_at desc, c.created_at desc
$$;

create or replace function library_toggle_useful(p_clip_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare me uuid := current_app_user_id();
begin
  if me is null or not exists (select 1 from library_clips where id = p_clip_id and removed_at is null) then
    return false;
  end if;
  delete from library_clip_useful where clip_id = p_clip_id and user_id = me;
  if found then return false; end if;
  insert into library_clip_useful (clip_id, user_id) values (p_clip_id, me) on conflict do nothing;
  return true;
end $$;

revoke all on function library_list() from public;
revoke all on function library_toggle_useful(uuid) from public;
grant execute on function library_list() to authenticated;
grant execute on function library_toggle_useful(uuid) to authenticated;

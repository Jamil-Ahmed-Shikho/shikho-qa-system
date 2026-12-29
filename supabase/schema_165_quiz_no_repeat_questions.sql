-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz: no repeat questions while unused ones remain
-- Apply after schema_164.
--
-- 1. An agent gets questions they have never had first; repeats only once those run out (oldest first).
-- 2. Scheduled quizzes offer the whole matching bank, not just 4 x the quiz length.
-- 3. Scheduled quizzes already created but not yet open get the wider set too.
-- ============================================================

create index if not exists idx_quiz_attempts_agent on quiz_attempts(agent_id);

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

  -- Pick question_count approved questions: first ones this agent has never had (if none are left, the
  -- ones had longest ago), and among those the ones their Team Lead's other agents have had least.
  select coalesce(array_agg(t.qid order by random()), '{}') into v_ids
  from (
    select p.question_id as qid
    from quiz_pool p
    join quiz_questions qq on qq.id = p.question_id and qq.status = 'approved'
    left join quiz_attempts qa
      on qa.quiz_id = p.quiz_id
     and p.question_id = any (qa.question_ids)
     and qa.agent_id in (select id from users where team_leader_id is not distinct from v_tl)
    left join (
      select x.qid, count(*) as times, max(h.started_at) as last_at
      from quiz_attempts h cross join lateral unnest(h.question_ids) as x(qid)
      where h.agent_id = v_me
      group by x.qid
    ) seen on seen.qid = p.question_id
    where p.quiz_id = p_quiz_id
    group by p.question_id, seen.times, seen.last_at
    order by coalesce(seen.times, 0), seen.last_at nulls first, count(qa.id), random()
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

create or replace function generate_scheduled_quizzes(p_days int default 7)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s quiz_schedules%rowtype;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  d date;
  v_start timestamptz;
  v_sites text[];
  v_id uuid;
  v_have int;
  v_created jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_cancelled jsonb := '[]'::jsonb;
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('quiz_schedule'));

  -- A holiday added after a quiz was created cancels it, if it hasn't started.
  for r in
    update quizzes z set status = 'cancelled', cancelled_at = now()
    where z.schedule_id is not null and z.status = 'published' and z.window_start > now()
      and exists (select 1 from holidays h where h.holiday_date = z.schedule_date and h.site_name is null)
    returning z.id
  loop
    v_cancelled := v_cancelled || to_jsonb(r.id);
  end loop;

  for s in select * from quiz_schedules where active order by start_time, name loop
    for i in 0 .. greatest(least(p_days, 14), 1) - 1 loop
      d := v_today + i;
      continue when not (extract(dow from d)::int = any (s.weekdays));
      continue when exists (select 1 from quizzes where schedule_id = s.id and schedule_date = d);
      v_start := (d + s.start_time) at time zone 'Asia/Dhaka';
      continue when v_start <= now();
      continue when exists (select 1 from holidays h where h.holiday_date = d and h.site_name is null);

      v_sites := s.site_names;
      if exists (select 1 from holidays h where h.holiday_date = d and h.site_name is not null) then
        v_sites := array(
          select x from unnest(case when cardinality(s.site_names) = 0 then array['Dhaka', 'Jashore'] else s.site_names end) as x
          where x not in (select h.site_name from holidays h where h.holiday_date = d and h.site_name is not null)
        );
        continue when cardinality(v_sites) = 0;
      end if;

      -- Someone already made a quiz by hand for these people that day.
      continue when exists (
        select 1 from quizzes z
        where z.schedule_id is null and z.status in ('draft', 'published')
          and (z.window_start at time zone 'Asia/Dhaka')::date = d
          and cardinality(z.agent_ids) = 0
          and (z.all_teams or z.team_names && s.team_names)
          and (cardinality(z.site_names) = 0 or cardinality(v_sites) = 0 or z.site_names && v_sites)
      );

      select count(*)::int into v_have from quiz_questions qq
        left join quiz_sources src on src.id = qq.source_id
       where qq.status = 'approved' and qq.language = s.language
         and (cardinality(s.topics) = 0 or qq.topic = any (s.topics))
         and (src.valid_until is null or src.valid_until >= d);
      if v_have < s.question_count then
        v_problems := v_problems || jsonb_build_object('schedule', s.name, 'date', d,
          'problem', format('Only %s approved questions match; %s are needed.', v_have, s.question_count));
        continue;
      end if;

      insert into quizzes (title, language, all_teams, team_names, site_names, include_ojt, window_start, window_end,
                           duration_seconds, question_count, created_by, status, schedule_id, schedule_date)
      values (s.name || ' — ' || to_char(d, 'FMDD Mon YYYY'), s.language, false, s.team_names, v_sites, s.include_ojt,
              v_start, v_start + make_interval(mins => s.open_minutes), s.duration_seconds, s.question_count,
              s.created_by, 'draft', s.id, d)
      returning id into v_id;

      -- Offer the whole matching bank (least recently used first, at most 300), so each agent can be given
      -- questions they haven't had and teammates get different ones.
      insert into quiz_pool (quiz_id, question_id)
      select v_id, qq.id from quiz_questions qq
        left join quiz_sources src on src.id = qq.source_id
        left join lateral (
          select max(z.window_start) as last_used from quiz_pool p join quizzes z on z.id = p.quiz_id
          where p.question_id = qq.id and z.status = 'published'
        ) u on true
       where qq.status = 'approved' and qq.language = s.language
         and (cardinality(s.topics) = 0 or qq.topic = any (s.topics))
         and (src.valid_until is null or src.valid_until >= d)
       order by u.last_used asc nulls first, random()
       limit 300;

      if not exists (select 1 from quiz_audience(v_id)) then
        delete from quizzes where id = v_id;
        v_problems := v_problems || jsonb_build_object('schedule', s.name, 'date', d, 'problem', 'No agents with an active login match these teams.');
        continue;
      end if;

      update quizzes set status = 'published', published_by = s.created_by, published_at = now() where id = v_id;
      v_created := v_created || jsonb_build_object('id', v_id, 'invites', s.send_invites);
    end loop;
  end loop;

  return jsonb_build_object('created', v_created, 'problems', v_problems, 'cancelled', v_cancelled);
end;
$$;

insert into quiz_pool (quiz_id, question_id)
select z.id, qq.id
from quizzes z
join quiz_schedules s on s.id = z.schedule_id
join quiz_questions qq on qq.status = 'approved' and qq.language = s.language
  and (cardinality(s.topics) = 0 or qq.topic = any (s.topics))
left join quiz_sources src on src.id = qq.source_id
where z.status = 'published' and z.window_start > now()
  and (src.valid_until is null or src.valid_until >= z.schedule_date)
on conflict do nothing;

-- schema_158: a question whose answer key was wrong can be marked "credit everyone".
-- Everyone who was given it gets the mark. Used for "B2S '27 live class start date"
-- (key said 5 July 2027; the true date, 10 Jan 2027, was option 3). The question text and
-- answers stay frozen; only this flag changes.
alter table quiz_questions add column if not exists credit_all boolean not null default false;

CREATE OR REPLACE FUNCTION public.quiz_finalize_attempt(p_attempt_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  where qq.credit_all
     or ((a.answers ->> (t.qid)::text) is not null
         and (a.answers ->> (t.qid)::text)::int = qq.correct_index);

  v_end := least(now(), a.deadline_at);
  update quiz_attempts set
    status = p_status,
    submitted_at = v_end,
    score = v_score,
    score_percent = round(100.0 * v_score / nullif(a.total, 0), 1),
    time_taken_seconds = greatest(0, round(extract(epoch from (v_end - a.started_at)))::int)
  where id = p_attempt_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.quiz_attempt_review(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      where o.val = case when qq.credit_all and (a.answers ->> qq.id::text) is not null
                      then (a.answers ->> qq.id::text) else qq.correct_index::text end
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
$function$;

CREATE OR REPLACE FUNCTION public.quiz_day_report(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb;
begin
  if not can_manage_quizzes() then return null; end if;
  if not exists (select 1 from quizzes where status = 'published' and (window_start at time zone 'Asia/Dhaka')::date = p_date) then
    return null;
  end if;
  perform quiz_finalize_expired();

  with qs as (
    select id, title, window_start, window_end, duration_seconds, question_count from quizzes
    where status = 'published' and (window_start at time zone 'Asia/Dhaka')::date = p_date
  ),
  rw as (
    select qs.id as quiz_id, a.agent_id, a.team_name, a.site_name, a.team_leader_id,
           coalesce(t.status in ('submitted', 'expired'), false) as attempted,
           case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end as pct,
           case when t.status in ('submitted', 'expired') then t.time_taken_seconds end as secs
    from qs
    cross join lateral quiz_audience_rows(qs.id) as a
    left join quiz_attempts t on t.quiz_id = qs.id and t.agent_id = a.agent_id
  ),
  aud as (
    select r.agent_id, u.name, coalesce(r.site_name, '—') as site, quiz_channel(r.team_name, r.site_name) as channel,
           r.team_leader_id, coalesce(tl.name, 'No Team Lead') as tl_name,
           r.attempted, r.pct, r.secs
    from (
      select agent_id, max(team_name) as team_name, max(site_name) as site_name, (array_agg(team_leader_id))[1] as team_leader_id,
             bool_or(attempted) as attempted, avg(pct) as pct, avg(secs) as secs from rw group by agent_id
    ) r
    join users u on u.id = r.agent_id
    left join users tl on tl.id = r.team_leader_id
  ),
  tot as (
    select count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all,
           round(avg(secs) filter (where attempted), 0) as avg_secs
    from aud
  ),
  sessions as (
    select qs.id as quiz_id, qs.title, qs.window_start, qs.window_end, qs.question_count,
           count(rw.agent_id)::int as audience, count(*) filter (where rw.attempted)::int as attempted
    from qs left join rw on rw.quiz_id = qs.id
    group by qs.id, qs.title, qs.window_start, qs.window_end, qs.question_count
    order by qs.window_start, qs.title
  ),
  by_channel as (
    select channel, count(*)::int as audience, count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by channel
    order by array_position(array['Dhaka Telesales', 'Jashore Telesales', 'Customer Experience', 'Retention', 'TS3P'], channel), channel
  ),
  by_tl as (
    select team_leader_id as tl_id, tl_name, min(channel) as channel, count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by team_leader_id, tl_name
    order by round(avg(coalesce(pct, 0)), 1) desc, tl_name
  ),
  absent_rows as (
    select name, tl_name, channel from aud where not attempted order by tl_name, name limit 60
  ),
  top_rows as (
    select name, channel, tl_name, round(pct, 1) as pct, round(secs, 0) as secs from aud
    where attempted order by pct desc, secs asc nulls last, name limit 5
  ),
  qstats as (
    select qq.question_text,
           count(*)::int as answered,
           round(100.0 * count(*) filter (where qq.credit_all or (t.answers ->> x.qid::text) = qq.correct_index::text) / count(*), 0) as correct_pct
    from quiz_attempts t
    join qs on qs.id = t.quiz_id
    cross join lateral unnest(t.question_ids) as x(qid)
    join quiz_questions qq on qq.id = x.qid
    where t.status in ('submitted', 'expired')
    group by qq.id, qq.question_text
    having count(*) >= 2
    order by correct_pct asc, qq.question_text
    limit 5
  )
  select jsonb_build_object(
    'date', p_date,
    'closed', (select bool_and(window_end < now()) from qs),
    'totals', (select to_jsonb(tot) from tot),
    'sessions', coalesce((select jsonb_agg(to_jsonb(sessions)) from sessions), '[]'::jsonb),
    'by_channel', coalesce((select jsonb_agg(to_jsonb(by_channel)) from by_channel), '[]'::jsonb),
    'by_tl', coalesce((select jsonb_agg(to_jsonb(by_tl)) from by_tl), '[]'::jsonb),
    'absentees', coalesce((select jsonb_agg(to_jsonb(absent_rows)) from absent_rows), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(top_rows)) from top_rows), '[]'::jsonb),
    'hardest', coalesce((select jsonb_agg(to_jsonb(qstats)) from qstats), '[]'::jsonb)
  ) into v;
  return v;
end;
$function$;

CREATE OR REPLACE FUNCTION public.quiz_report(p_quiz_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  q quizzes%rowtype;
  v jsonb;
begin
  if not can_manage_quizzes() then return null; end if;
  select * into q from quizzes where id = p_quiz_id and status = 'published';
  if not found then return null; end if;
  perform quiz_finalize_expired();

  with aud as (
    select u.id as agent_id, u.name, coalesce(u.site_name, '—') as site, u.team_leader_id,
           coalesce(tl.name, 'No Team Lead') as tl_name,
           coalesce(t.status in ('submitted', 'expired'), false) as attempted,
           case when t.status in ('submitted', 'expired') then coalesce(t.score_percent, 0) end as pct,
           t.time_taken_seconds as secs
    from quiz_audience(p_quiz_id) a(aid)
    join users u on u.id = a.aid
    left join users tl on tl.id = u.team_leader_id
    left join quiz_attempts t on t.quiz_id = p_quiz_id and t.agent_id = u.id
  ),
  tot as (
    select count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended,
           round(avg(coalesce(pct, 0)), 1) as avg_all,
           round(avg(secs) filter (where attempted), 0) as avg_secs
    from aud
  ),
  by_site as (
    select site, count(*)::int as audience, count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by site order by site
  ),
  by_tl as (
    select team_leader_id as tl_id, tl_name, min(site) as site, count(*)::int as audience,
           count(*) filter (where attempted)::int as attempted,
           round(avg(pct), 1) as avg_attended, round(avg(coalesce(pct, 0)), 1) as avg_all
    from aud group by team_leader_id, tl_name
    order by round(avg(coalesce(pct, 0)), 1) desc, tl_name
  ),
  absent_rows as (
    select name, tl_name, site from aud where not attempted order by tl_name, name limit 60
  ),
  top_rows as (
    select name, site, tl_name, pct, secs from aud where attempted order by pct desc, secs asc nulls last, name limit 5
  ),
  qstats as (
    select qq.question_text,
           count(*)::int as answered,
           round(100.0 * count(*) filter (where qq.credit_all or (t.answers ->> x.qid::text) = qq.correct_index::text) / count(*), 0) as correct_pct
    from quiz_attempts t
    cross join lateral unnest(t.question_ids) as x(qid)
    join quiz_questions qq on qq.id = x.qid
    where t.quiz_id = p_quiz_id and t.status in ('submitted', 'expired')
    group by qq.id, qq.question_text
    having count(*) >= 2
    order by correct_pct asc, qq.question_text
    limit 5
  )
  select jsonb_build_object(
    'quiz', jsonb_build_object('id', q.id, 'title', q.title, 'window_start', q.window_start, 'window_end', q.window_end,
                                'duration_seconds', q.duration_seconds, 'question_count', q.question_count, 'closed', q.window_end < now()),
    'totals', (select to_jsonb(tot) from tot),
    'by_site', coalesce((select jsonb_agg(to_jsonb(by_site)) from by_site), '[]'::jsonb),
    'by_tl', coalesce((select jsonb_agg(to_jsonb(by_tl)) from by_tl), '[]'::jsonb),
    'absentees', coalesce((select jsonb_agg(to_jsonb(absent_rows)) from absent_rows), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(top_rows)) from top_rows), '[]'::jsonb),
    'hardest', coalesce((select jsonb_agg(to_jsonb(qstats)) from qstats), '[]'::jsonb)
  ) into v;
  return v;
end;
$function$;

update quiz_questions set credit_all = true where id = 'f8f88c95-ea37-4817-bd62-b7cee54f838d';

-- Re-score every finished attempt that was given that question (same formula as quiz_finalize_attempt).
update quiz_attempts a set
  score = s.v,
  score_percent = round(100.0 * s.v / nullif(a.total, 0), 1)
from (
  select t.id,
    (select count(*)::int from unnest(t.question_ids) as u(qid)
       join quiz_questions qq on qq.id = u.qid
      where qq.credit_all
         or ((t.answers ->> u.qid::text) is not null
             and (t.answers ->> u.qid::text)::int = qq.correct_index)) as v
  from quiz_attempts t
  where t.status in ('submitted','expired')
    and 'f8f88c95-ea37-4817-bd62-b7cee54f838d'::uuid = any(t.question_ids)
) s
where a.id = s.id;

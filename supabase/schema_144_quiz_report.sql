-- ============================================================
-- SHIKHO QA SYSTEM — Daily Quiz, Phase 4: the quiz report (schema_144). Apply after 143.
-- One quiz -> attendance and score analysis by site and by Team Lead, who was absent,
-- the top scorers and the hardest questions. Managers only (can_manage_quizzes()).
-- Absent = no finished attempt; counted as 0 in the "all agents" average (CLAUDE.md, Daily Quiz).
-- ============================================================

create or replace function quiz_report(p_quiz_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
           round(100.0 * count(*) filter (where (t.answers ->> x.qid::text) = qq.correct_index::text) / count(*), 0) as correct_pct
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
$$;
revoke all on function quiz_report(uuid) from public;
grant execute on function quiz_report(uuid) to authenticated;

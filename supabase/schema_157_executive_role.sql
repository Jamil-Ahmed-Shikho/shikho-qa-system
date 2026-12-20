-- schema_157_executive_role.sql
-- Adds a new, view-only 'executive' role (Sales Excellence leadership / COO-level
-- visibility, 2026-12-20). Extends every existing read-only report function and
-- SELECT-only RLS policy that already grants super_admin/qa_manager unrestricted,
-- company-wide read access to also grant 'executive' the identical read access.
-- Deliberately untouched: every write/action function (pip_decide, ojt_transition,
-- set_*, create/update/cancel_calibration_session, ...) and every INSERT/UPDATE/
-- DELETE/ALL RLS policy -- 'executive' never gets a single write path anywhere.
-- Also excluded on purpose: can_manage_quizzes() (a permission GATE for quiz
-- management, not a report -- widening it would hand 'executive' real write
-- power over the quiz bank/schedule) and calibration_report_recipients() (email
-- addresses released only to whoever can press "Send report", an action the UI
-- never offers 'executive'; nothing reads this function with 'executive' anyway).

begin;

alter table users drop constraint users_role_check;
alter table users add constraint users_role_check
  check (role in ('super_admin','qa_manager','manager','qa_auditor','team_lead','agent','executive'));

-- ── Read-only report functions ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.agent_coaching_history(p_agent_id uuid)
 RETURNS TABLE(briefing_id uuid, audit_id uuid, scheduled_at timestamp with time zone, status text, attended boolean, priority text, conductor_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id, b.audit_id, b.scheduled_at, b.status, b.attended, b.priority, u.name
    from briefings b
    join users u on u.id = b.conducted_by
   where b.agent_id = p_agent_id
     and b.status <> 'cancelled'
     and current_app_role() in ('super_admin', 'qa_manager', 'executive', 'qa_auditor')
   order by b.scheduled_at desc
   limit 20
$function$;
CREATE OR REPLACE FUNCTION public.calibration_alignment(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  v_participant boolean;
  v_admin boolean := (v_role in ('super_admin', 'qa_manager', 'executive'));
  a calibration_alignment%rowtype;
  v_by_name text;
begin
  if not exists (select 1 from calibration_sessions where id = p_session_id) then return null; end if;
  select exists (select 1 from calibration_participants where session_id = p_session_id and user_id = v_me) into v_participant;
  if not v_participant and not v_admin then return null; end if;

  select * into a from calibration_alignment where session_id = p_session_id;
  if not found then
    return jsonb_build_object('recorded', false);
  end if;
  select name into v_by_name from users where id = a.aligned_by;

  return jsonb_build_object(
    'recorded', true,
    'aligned_score_percent', a.aligned_score_percent,
    'aligned_critical_fail', a.aligned_critical_fail,
    'aligned_by_name', v_by_name,
    'aligned_at', a.aligned_at,
    'params', (select coalesce(jsonb_agg(jsonb_build_object('parameter_id', p.parameter_id, 'passed', p.passed)), '[]'::jsonb)
                 from calibration_alignment_params p where p.session_id = p_session_id),
    'fatals', (select coalesce(jsonb_agg(f.fatal_parameter_id), '[]'::jsonb)
                 from calibration_alignment_fatals f where f.session_id = p_session_id)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.calibration_results(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  s calibration_sessions%rowtype;
  v_participant boolean;
  v_admin boolean := (v_role in ('super_admin', 'qa_manager', 'executive'));
  v_mine boolean;
  v_revealed boolean;
  v_scores jsonb;
begin
  select * into s from calibration_sessions where id = p_session_id;
  if not found then return null; end if;
  select exists (select 1 from calibration_participants where session_id = p_session_id and user_id = v_me) into v_participant;
  if not v_participant and not v_admin then return null; end if;
  select exists (select 1 from calibration_scores where session_id = p_session_id and user_id = v_me) into v_mine;

  v_revealed := s.status = 'closed'
    or (s.status = 'scheduled' and now() >= s.scheduled_at and (v_mine or not v_participant));

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', c.user_id,
      'name', u.name,
      'role', u.role,
      'score_percent', c.score_percent,
      'critical_fail', c.critical_fail,
      'notes', c.notes,
      'submitted_at', c.submitted_at,
      'params', (select coalesce(jsonb_agg(jsonb_build_object('parameter_id', p.parameter_id, 'passed', p.passed)), '[]'::jsonb)
                   from calibration_score_params p where p.score_id = c.id),
      'fatals', (select coalesce(jsonb_agg(f.fatal_parameter_id), '[]'::jsonb)
                   from calibration_score_fatals f where f.score_id = c.id)
    ) order by u.name), '[]'::jsonb)
    into v_scores
    from calibration_scores c join users u on u.id = c.user_id
   where c.session_id = p_session_id and (v_revealed or c.user_id = v_me);

  return jsonb_build_object(
    'is_participant', v_participant,
    'my_submitted', v_mine,
    'can_score', v_participant and not v_mine and s.status = 'scheduled',
    'revealed', v_revealed,
    'submitted_count', (select count(*) from calibration_scores where session_id = p_session_id),
    'participant_count', (select count(*) from calibration_participants where session_id = p_session_id),
    'scores', v_scores
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.campaign_report_scope(p_manager_id uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
begin
  if v_role in ('super_admin', 'qa_manager', 'executive') then
    if p_manager_id is null then
      return null;                                    -- no restriction: every agent
    end if;
    return (select coalesce(array_agg(c), '{}') from manager_chain_ids(p_manager_id) c);
  end if;

  if v_role = 'qa_auditor' then
    if p_manager_id is null then
      return null;                                    -- unrestricted, same as Deputy Manager
    end if;
    return (
      select coalesce(array_agg(chain.id), '{}')
      from (
        with recursive c as (
          select u.id from users u where u.manager_id = p_manager_id and u.role = 'team_lead'
          union
          select u.id from users u join c on u.team_leader_id = c.id
        )
        select id from c
      ) chain
    );
  end if;

  if v_role = 'manager' then
    -- A Manager always sees their OWN chain — manager_chain_ids() ignores
    -- p_manager_id from a non-admin caller anyway, but pass null explicitly
    -- so that is never in question here.
    return (select coalesce(array_agg(c), '{}') from manager_chain_ids(null) c);
  end if;

  if v_role = 'team_lead' then
    -- Own team's agents only, no drill-down lever at all — same scoping
    -- pattern as everywhere else Team Lead appears in the app (§2:
    -- team_agent_ids()). p_manager_id is simply never consulted here: a
    -- Team Lead has no manager-chain concept and no ability to view
    -- another team or another Team Lead's data. team_agent_ids(null)
    -- means "me" and, like manager_chain_ids(), refuses to resolve anyone
    -- else's team for a non-admin caller — so this is safe even if
    -- something upstream ever passed a foreign id by mistake.
    return (select coalesce(array_agg(c), '{}') from team_agent_ids(null) c);
  end if;

  return '{}'::uuid[];                                -- any other role: nothing
end;
$function$;
CREATE OR REPLACE FUNCTION public.course_sales_report(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(team_name text, site_name text, team_leader_id uuid, team_leader_name text, agent_id uuid, agent_name text, course_name text, purchase_type text, sale_count integer, revenue_usd numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_has_rate boolean := exists (select 1 from currency_conversion_rates);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;
  if not v_has_rate then
    return; -- nothing to convert to USD yet
  end if;

  return query
  select
    coalesce(u.team_name, 'Unassigned'),
    coalesce(u.site_name, 'Unassigned'),
    u.team_leader_id,
    coalesce(tl.name, 'Unassigned'),
    u.id,
    u.name,
    coalesce(t.course_name, 'Not captured'),
    coalesce(t.purchase_type, 'Not captured'),
    count(*)::int,
    round(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 2)
    from agent_revenue_transactions t
    join users u on u.id = t.agent_id
    left join users tl on tl.id = u.team_leader_id
   where t.purchase_created_at >= p_from and t.purchase_created_at < p_to
     and u.role = 'agent'
     and (
       v_role in ('super_admin', 'qa_manager', 'executive')
       or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and u.team_leader_id = v_me)
       or (v_role = 'manager' and u.id in (select a from manager_chain_ids() as a))
     )
   group by u.team_name, u.site_name, u.team_leader_id, tl.name, u.id, u.name, t.course_name, t.purchase_type
   order by 10 desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.dm_coaching_candidates(p_dm_id uuid)
 RETURNS TABLE(agent_id uuid, agent_name text, team_name text, site_name text, coaching_type text, context text, last_session_at timestamp with time zone, last_session_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_zero_teams text[] := dm_zero_seller_coaching_teams(p_dm_id);
  v_pip_teams text[] := dm_owned_teams(p_dm_id);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then return; end if;

  return query
  select u.id, u.name, u.team_name, u.site_name,
         'zero_seller'::text,
         zss.current_streak_weeks::text || ' week' || (case when zss.current_streak_weeks = 1 then '' else 's' end)
           || ' zero-seller' || (case when zss.last_sale_date is not null then ' — last sale ' || to_char(zss.last_sale_date, 'DD Mon') else '' end),
         ls.scheduled_at, ls.status
    from agent_zero_seller_status zss
    join users u on u.id = zss.agent_id
    left join lateral (
      select s.scheduled_at, s.status from dm_coaching_sessions s
       where s.deputy_manager_id = p_dm_id and s.agent_id = zss.agent_id and s.session_type = 'zero_seller'
       order by s.scheduled_at desc limit 1
    ) ls on true
   where zss.current_streak_weeks > 0
     and u.role = 'agent' and u.is_active and u.team_name = any (v_zero_teams)

  union all

  select u.id, u.name, u.team_name, u.site_name,
         'pip'::text,
         'PIP' || (case when pc.target_revenue is not null then ' — target $' || pc.target_revenue::text else '' end)
           || ' — cycle ends ' || to_char(cyc.end_date, 'DD Mon'),
         ls.scheduled_at, ls.status
    from pip_candidates pc
    join pip_cycles cyc on cyc.id = pc.pip_cycle_id
    join users u on u.id = pc.agent_id
    left join lateral (
      select s.scheduled_at, s.status from dm_coaching_sessions s
       where s.deputy_manager_id = p_dm_id and s.agent_id = pc.agent_id and s.session_type = 'pip'
       order by s.scheduled_at desc limit 1
    ) ls on true
   where pc.status = 'approved'
     and u.role = 'agent' and u.is_active and u.team_name = any (v_pip_teams)

  order by 5, 2;
end;
$function$;
CREATE OR REPLACE FUNCTION public.dm_reaudit_candidates(p_dm_id uuid, p_limit integer DEFAULT 50)
 RETURNS TABLE(audit_id uuid, agent_id uuid, agent_name text, sales_coach_id uuid, sales_coach_name text, score_percent numeric, submitted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then return; end if;

  return query
  select a.id, u.id, u.name, sc.id, sc.name, a.score_percent, a.submitted_at
    from audits a
    join users u on u.id = a.agent_id
    join users sc on sc.id = a.auditor_id
   where a.check_mode = 'audit' and a.status = 'submitted'
     and sc.role = 'qa_auditor'
     and not exists (select 1 from dm_reaudit_assignments ra where ra.original_audit_id = a.id)
   order by a.submitted_at desc
   limit p_limit;
end;
$function$;
CREATE OR REPLACE FUNCTION public.dm_reaudit_queue(p_dm_id uuid)
 RETURNS TABLE(assignment_id uuid, original_audit_id uuid, reaudit_audit_id uuid, agent_id uuid, agent_name text, sales_coach_id uuid, sales_coach_name text, original_score numeric, assigned_at timestamp with time zone, reaudit_status text, deviation_points numeric, quality_pct numeric, completed_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then return; end if;

  return query
  select ra.id, ra.original_audit_id, ra.reaudit_audit_id,
         u.id, u.name, sc.id, sc.name,
         oa.score_percent, ra.assigned_at,
         na.status, ra.deviation_points, ra.quality_pct, ra.completed_at
    from dm_reaudit_assignments ra
    join audits oa on oa.id = ra.original_audit_id
    join audits na on na.id = ra.reaudit_audit_id
    join users u on u.id = oa.agent_id
    join users sc on sc.id = ra.sales_coach_id
   where ra.deputy_manager_id = p_dm_id
   order by ra.assigned_at desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.evaluation_tracking_report(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(audit_id uuid, agent_id uuid, agent_name text, team_name text, site_name text, team_leader_id uuid, team_leader_name text, auditor_id uuid, auditor_name text, submitted_at timestamp with time zone, viewed_at timestamp with time zone, view_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select a.id, a.agent_id, u.name, u.team_name, u.site_name, tl.id, tl.name, qa.id, qa.name,
         a.submitted_at, v.last_viewed_at, coalesce(v.view_count, 0)
    from audits a
    join users u on u.id = a.agent_id
    left join users tl on tl.id = u.team_leader_id
    left join users qa on qa.id = a.auditor_id
    left join audit_result_views v on v.audit_id = a.id
   where a.status = 'submitted' and a.check_mode = 'audit'
     and a.submitted_at >= p_from and a.submitted_at < p_to
     and (
       v_role in ('super_admin', 'qa_manager', 'executive')
       or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and a.agent_id in (select x from team_agent_ids() as x))
       or (v_role = 'manager' and a.agent_id in (select x from manager_chain_ids() as x))
     )
   order by a.submitted_at desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.library_courses()
 RETURNS TABLE(course_name text, sold_7d integer, sold_90d integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.course_name,
         count(*) filter (where t.purchase_created_at > now() - interval '7 days')::int,
         count(*)::int
  from agent_revenue_transactions t
  where current_app_role() in ('super_admin', 'qa_manager', 'executive', 'qa_auditor')
    and t.course_name is not null
    and t.purchase_created_at > now() - interval '90 days'
  group by t.course_name
$function$;
CREATE OR REPLACE FUNCTION public.manager_chain_ids(p_manager_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller uuid := current_app_user_id();
  v_role text := current_app_role();
  v_target uuid := coalesce(p_manager_id, current_app_user_id());
begin
  if v_target is null then
    return;
  end if;

  if v_target is distinct from v_caller and coalesce(v_role, '') not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;

  return query
  with recursive chain as (
    select u.id
    from users u
    where u.manager_id = v_target
      and u.role = 'team_lead'
    union
    select u.id
    from users u
    join chain c on u.team_leader_id = c.id
  )
  select chain.id from chain;
end;
$function$;
CREATE OR REPLACE FUNCTION public.ojt_candidates(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(agent_id uuid, name text, email text, team_name text, site_name text, team_leader_id uuid, team_leader_name text, trainer_name text, employment_stage text, quality_auditor_id uuid, quality_auditor_name text, ojt_start_date date, days_in_stage integer, re_training_start_date date, re_training_end_date date, re_training_days_left integer, ojt_calls_this_week integer, ojt_target integer, re_training_call_done boolean, last_audited_at timestamp with time zone, last_coached_at timestamp with time zone, last_week_usd numeric, this_week_usd numeric, last_week_computed boolean, last_week_avg_score numeric, this_week_avg_score numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_week date := sales_week_start((now() at time zone 'Asia/Dhaka')::date);
  v_last date := v_week - 7;
  v_wk_start timestamptz := (v_week::timestamp at time zone 'Asia/Dhaka');
  v_wk_end timestamptz := ((v_week + 7)::timestamp at time zone 'Asia/Dhaka');
  v_lstart timestamptz := ((v_week - 7)::timestamp at time zone 'Asia/Dhaka');
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_has_rate boolean := exists (select 1 from currency_conversion_rates);
  v_last_week_computed boolean := revenue_week_computed(v_last);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then return; end if;
  if p_view not in ('mine', 'team') then raise exception 'Choose My view or Team view.'; end if;

  return query
  select u.id, u.name, u.email, u.team_name, u.site_name,
         u.team_leader_id, tl.name, tr.name, u.employment_stage,
         u.quality_auditor_id, qa.name,
         u.ojt_start_date,
         (v_today - coalesce(
            case when u.employment_stage = 're_training' then h.re_training_start_date end,
            u.ojt_start_date, u.created_at::date))::int,
         h.re_training_start_date, h.re_training_end_date,
         case when u.employment_stage = 're_training' and h.re_training_end_date is not null
              then greatest(0, (h.re_training_end_date - v_today))::int end,
         (select count(*)::int from audits a where a.agent_id = u.id and a.status <> 'draft' and a.check_mode = 'audit'
           and a.submitted_at >= v_wk_start and a.submitted_at < v_wk_end),
         audit_target_for(true, null, u.team_name, v_week),
         case when u.employment_stage = 're_training' and h.re_training_start_date is not null then exists (
                select 1 from audits a where a.agent_id = u.id and a.status <> 'draft' and a.check_mode = 'audit'
                 and a.submitted_at >= (h.re_training_start_date::timestamp at time zone 'Asia/Dhaka')
                 and a.submitted_at < ((h.re_training_end_date + 1)::timestamp at time zone 'Asia/Dhaka')
              ) end,
         (select max(a.submitted_at) from audits a where a.agent_id = u.id and a.status <> 'draft' and a.check_mode = 'audit'),
         (select max(b.scheduled_at) from briefings b where b.agent_id = u.id and b.status = 'completed'),
         case when v_has_rate then (select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0)
                                      from agent_revenue_transactions t where t.agent_id = u.id and t.purchase_created_at >= v_lstart and t.purchase_created_at < v_wk_start) end,
         case when v_has_rate then (select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0)
                                      from agent_revenue_transactions t where t.agent_id = u.id and t.purchase_created_at >= v_wk_start) end,
         v_last_week_computed,
         (select round(avg(a.score_percent), 1) from audits a where a.agent_id = u.id and a.status <> 'draft' and a.submitted_at >= v_lstart and a.submitted_at < v_wk_start),
         (select round(avg(a.score_percent), 1) from audits a where a.agent_id = u.id and a.status <> 'draft' and a.submitted_at >= v_wk_start and a.submitted_at < v_wk_end)
    from users u
    left join users tl on tl.id = u.team_leader_id
    left join users tr on tr.id = u.trainer_id
    left join users qa on qa.id = u.quality_auditor_id
    left join lateral (
      select h2.re_training_start_date, h2.re_training_end_date
        from ojt_status_history h2
       where h2.agent_id = u.id and h2.to_stage = 're_training'
       order by h2.changed_at desc limit 1
    ) h on true
   where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 're_training')
     and (
       v_role in ('super_admin', 'qa_manager', 'executive')
       or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and u.team_leader_id = v_me)
       or (v_role = 'manager' and u.id in (select a from manager_chain_ids() as a))
     )
   order by u.employment_stage, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.portal_usage_report(p_scope text, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(user_id uuid, name text, role text, team_name text, site_name text, team_leader_name text, quality_auditor_name text, last_active_date date, days_since_active integer, active_days_7 integer, active_days_30 integer, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_scoped_ids uuid[];
begin
  if p_scope not in ('back_office', 'frontline') then raise exception 'Choose back_office or frontline.'; end if;
  if p_view not in ('mine', 'team') then raise exception 'Choose My view or Team view.'; end if;
  if v_role is null or v_role = 'agent' then return; end if;

  if v_role in ('super_admin', 'qa_manager', 'executive') then
    v_scoped_ids := null;  -- unrestricted
  elsif v_role = 'manager' then
    -- manager_chain_ids() returns this manager's Team Leads AND their agents (schema_007) — used
    -- for BOTH scopes here: intersected with the back_office role filter below it naturally yields
    -- just the chain's Team Leads, intersected with the frontline role filter it yields just the
    -- chain's agents. Always append self so the Manager's own row shows in Back Office.
    select array_agg(a) into v_scoped_ids from manager_chain_ids() as a;
    v_scoped_ids := array_append(coalesce(v_scoped_ids, '{}'::uuid[]), v_me);
  elsif v_role = 'team_lead' then
    if p_scope = 'back_office' then
      v_scoped_ids := array[v_me];  -- just themselves — a Team Lead supervises agents, not other staff
    else
      select array_agg(a) into v_scoped_ids from team_agent_ids() as a;
    end if;
  elsif v_role = 'qa_auditor' then
    if p_scope = 'back_office' then
      v_scoped_ids := array[v_me];  -- just themselves — same reasoning as Team Lead
    elsif p_view = 'mine' then
      -- Qualified: this function's own OUT parameter "role" would otherwise collide with a bare
      -- reference to users.role (§14's own documented lesson about RETURNS TABLE column names).
      select array_agg(u.id) into v_scoped_ids from users u where u.quality_auditor_id = v_me and u.role = 'agent';
    else
      v_scoped_ids := null;  -- Team View: unrestricted, matching the standing My View/Team View rule (§2)
    end if;
  else
    v_scoped_ids := array[v_me];
  end if;

  return query
  with base as (
    select u.id, u.name, u.role, u.team_name, u.site_name, u.team_leader_id, u.quality_auditor_id
      from users u
     where u.is_active
       and (
         (p_scope = 'back_office' and u.role in ('super_admin', 'qa_manager', 'executive', 'manager', 'team_lead', 'qa_auditor'))
         or (p_scope = 'frontline' and u.role = 'agent')
       )
       and (v_scoped_ids is null or u.id = any(v_scoped_ids))
  ),
  agg as (
    select d.user_id,
           max(d.activity_date) as last_active,
           count(*) filter (where d.activity_date >= v_today - 6) as days7,
           count(*) filter (where d.activity_date >= v_today - 29) as days30
      from user_activity_days d
     where d.user_id in (select id from base)
     group by d.user_id
  )
  select
    b.id, b.name, b.role, b.team_name, b.site_name,
    tl.name, qa.name,
    agg.last_active,
    case when agg.last_active is null then null else (v_today - agg.last_active) end,
    coalesce(agg.days7, 0)::int, coalesce(agg.days30, 0)::int,
    case
      when agg.last_active is null then 'never'
      when agg.last_active >= v_today - 2 then 'active'
      when agg.last_active >= v_today - 13 then 'low_usage'
      else 'inactive'
    end
    from base b
    left join agg on agg.user_id = b.id
    left join users tl on tl.id = b.team_leader_id
    left join users qa on qa.id = b.quality_auditor_id
   order by b.name;
end $function$;
CREATE OR REPLACE FUNCTION public.qa_agent_queue(p_view text DEFAULT 'mine'::text)
 RETURNS TABLE(agent_id uuid, name text, email text, team_name text, site_name text, employment_stage text, vintage_label text, team_leader_id uuid, quality_auditor_id uuid, quality_auditor_name text, has_target boolean, base_target integer, bonus_applied boolean, bonus_reasons text[], final_target integer, target_frozen boolean, done_this_week integer, last_audited_at timestamp with time zone, last_coached_at timestamp with time zone, last_week_usd numeric, this_week_usd numeric, last_week_computed boolean, last_week_revenue_target_usd numeric, last_week_avg_score numeric, this_week_avg_score numeric, ryg text, critical_recent boolean, on_pip boolean, zero_streak integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  v_week date := sales_week_start((now() at time zone 'Asia/Dhaka')::date);
  v_last date := v_week - 7;
  v_start timestamptz := (v_week::timestamp at time zone 'Asia/Dhaka');
  v_end timestamptz := ((v_week + 7)::timestamp at time zone 'Asia/Dhaka');
  v_lstart timestamptz := ((v_week - 7)::timestamp at time zone 'Asia/Dhaka');
  v_has_rate boolean := exists (select 1 from currency_conversion_rates);
  v_last_week_computed boolean := revenue_week_computed(v_last);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then return; end if;
  if p_view not in ('mine', 'team') then raise exception 'Choose My view or Team view.'; end if;

  return query
  select u.id, u.name, u.email, u.team_name, u.site_name, u.employment_stage,
         vintage_label_for_week(u.employment_stage, u.joining_date, (now() at time zone 'Asia/Dhaka')::date),
         u.team_leader_id,
         u.quality_auditor_id, qa.name,
         (w.id is not null), w.base_target, coalesce(w.bonus_applied, false), coalesce(w.bonus_reasons, '{}'::text[]), w.final_target,
         coalesce(w.target_frozen, false),
         (select count(*)::int from audits au where au.agent_id = u.id and au.status <> 'draft' and au.check_mode = 'audit' and au.submitted_at >= v_start and au.submitted_at < v_end),
         (select max(au.submitted_at) from audits au where au.agent_id = u.id and au.status <> 'draft' and au.check_mode = 'audit'),
         (select max(b.scheduled_at) from briefings b where b.agent_id = u.id and b.status = 'completed'),
         case when v_has_rate then (select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0)
                                      from agent_revenue_transactions t where t.agent_id = u.id and t.purchase_created_at >= v_lstart and t.purchase_created_at < v_start) end,
         case when v_has_rate then (select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0)
                                      from agent_revenue_transactions t where t.agent_id = u.id and t.purchase_created_at >= v_start) end,
         v_last_week_computed,
         revenue_target_for(u.employment_stage = 'ojt', vintage_label_for_week(u.employment_stage, u.joining_date, v_last), u.team_name, v_last),
         (select round(avg(au.score_percent), 1) from audits au where au.agent_id = u.id and au.status <> 'draft' and au.submitted_at >= v_lstart and au.submitted_at < v_start),
         (select round(avg(au.score_percent), 1) from audits au where au.agent_id = u.id and au.status <> 'draft' and au.submitted_at >= v_start and au.submitted_at < v_end),
         (select s.status from agent_current_status s where s.agent_id = u.id),
         -- 1-week-ish badge (schema_106): a critical fatal SUBMITTED in the trailing window, not a
         -- read of RYG's own 4-week critical_fatal_count any more.
         exists (
           select 1 from audits au where au.agent_id = u.id and au.status <> 'draft' and au.check_mode = 'audit'
             and au.critical_fail = true and au.submitted_at >= v_lstart and au.submitted_at < v_end
         ),
         exists (select 1 from pip_candidates pc join pip_cycles c on c.id = pc.pip_cycle_id
                  where pc.agent_id = u.id and pc.status = 'approved' and c.start_date <= v_week + 6 and c.end_date >= v_week),
         -- Zero-seller streak only means anything where a revenue target actually exists for this
         -- agent's team/vintage — a channel with no target configured (CX Non-Voice right now) has
         -- $0 revenue by design, not by underperformance (schema_104).
         case when revenue_target_for(u.employment_stage = 'ojt', vintage_label_for_week(u.employment_stage, u.joining_date, v_last), u.team_name, v_last) is not null
              then coalesce((select z.current_streak_weeks from agent_zero_seller_status z where z.agent_id = u.id), 0)
              else 0 end
    from users u
    left join agent_weekly_audit_target w on w.agent_id = u.id and w.week_start = v_week
    left join users qa on qa.id = u.quality_auditor_id
   where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
     and (
       (u.employment_stage = 'active' and (u.joining_date is null or u.joining_date <= v_week + 6))
       or (u.employment_stage = 'ojt' and (u.ojt_start_date is null or u.ojt_start_date <= v_week + 6))
     )
     and (
       v_role in ('super_admin', 'qa_manager', 'executive')
       or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and u.team_leader_id = v_me)
       or (v_role = 'manager' and u.id in (select a from manager_chain_ids() as a))
     )
   order by u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_auditor_ranking(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, agents_assigned integer, audits_done integer, audit_target integer, audit_pct numeric, coaching_completed integer, coaching_scheduled integer, coaching_target_total integer, coaching_pct numeric, engaged_agent_count integer, coached_agent_count integer, sales_growth_pct numeric, revenue_now_usd numeric, revenue_prior_usd numeric, new_joiner_count integer, new_joiner_growth_pct numeric, nj_revenue_now_usd numeric, nj_revenue_prior_usd numeric, coached_revenue_usd numeric, agent_recovery_pct numeric, zero_seller_recovery_pct numeric, zero_seller_was_count integer, zero_seller_recovered_count integer, pip_recovery_pct numeric, pip_concluded_this_month integer, qa_score numeric, has_trainer_activity boolean, trainer_score numeric, total_score numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_prior_from timestamptz;
  v_weeks numeric;
  v_coaching_weekly_target int;
  v_w_audit numeric; v_w_coaching numeric; v_w_growth numeric;
  v_w_nj numeric; v_w_recovery numeric; v_w_zero numeric;
  v_w_cert numeric; v_w_trainer_rev numeric; v_w_discontinuation numeric;
  v_month_start timestamptz; v_month_end timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  v_prior_from := p_from - (p_to - p_from);
  v_weeks := greatest(1, extract(epoch from (p_to - p_from)) / (7 * 24 * 3600));

  select t.weekly_target into v_coaching_weekly_target from qa_coaching_targets t where t.effective_to is null;
  select w.w_audit, w.w_coaching, w.w_sales_growth, w.w_new_joiner_growth, w.w_agent_recovery, w.w_zero_seller
    into v_w_audit, v_w_coaching, v_w_growth, v_w_nj, v_w_recovery, v_w_zero
    from qa_impact_weights w where w.effective_to is null;
  select tw.w_certification, tw.w_revenue, tw.w_discontinuation
    into v_w_cert, v_w_trainer_rev, v_w_discontinuation
    from qa_trainer_weights tw where tw.effective_to is null;

  v_month_start := date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  v_month_end := (date_trunc('month', now() at time zone 'Asia/Dhaka') + interval '1 month') at time zone 'Asia/Dhaka';

  return query
  with auditors as (
    select u.id, u.name from users u where u.role = 'qa_auditor' and u.is_active
      and (v_role <> 'qa_auditor' or p_view = 'team' or u.id = v_me)
  ),
  agents as (
    select a.id as agent_id, a.quality_auditor_id
    from users a
    where a.role = 'agent' and a.quality_auditor_id is not null
      and a.is_active and a.employment_stage in ('ojt', 'active')
      and (
        (a.employment_stage = 'active' and (a.joining_date is null or a.joining_date < p_to::date))
        or (a.employment_stage = 'ojt' and (a.ojt_start_date is null or a.ojt_start_date < p_to::date))
      )
  ),
  agent_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from agents ag group by ag.quality_auditor_id
  ),
  audit_counts as (
    select ad.auditor_id, count(*)::int as n
    from audits ad
    where ad.status = 'submitted' and ad.check_mode = 'audit' and ad.submitted_at >= p_from and ad.submitted_at < p_to
    group by ad.auditor_id
  ),
  audit_targets as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(t.final_target), 0)::int as target
    from agent_weekly_audit_target t
    join agents ag on ag.agent_id = t.agent_id
    where t.week_start >= p_from::date and t.week_start < p_to::date
    group by ag.quality_auditor_id
  ),
  coaching_counts as (
    select b.conducted_by as auditor_id,
           count(*) filter (where b.status = 'completed')::int as completed,
           count(*) filter (where b.status <> 'cancelled')::int as scheduled
    from briefings b
    where b.scheduled_at >= p_from and b.scheduled_at < p_to
    group by b.conducted_by
  ),
  -- Attribution (Line Manager decision iii, 2026-12-01): did THIS auditor personally
  -- audit or coach THIS agent in THIS period — not merely "is the agent on their
  -- portfolio". engaged_agents (audited OR coached) feeds the growth SCORE;
  -- coached_agents (coached only, a strict subset) feeds the PAYOUT revenue base below.
  engaged_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from agents ag
    where exists (
        select 1 from audits ad
        where ad.agent_id = ag.agent_id and ad.auditor_id = ag.quality_auditor_id
          and ad.status = 'submitted' and ad.check_mode = 'audit'
          and ad.submitted_at >= p_from and ad.submitted_at < p_to
      )
      or exists (
        select 1 from briefings b
        where b.agent_id = ag.agent_id and b.conducted_by = ag.quality_auditor_id
          and b.status = 'completed'
          and b.scheduled_at >= p_from and b.scheduled_at < p_to
      )
  ),
  coached_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from agents ag
    where exists (
        select 1 from briefings b
        where b.agent_id = ag.agent_id and b.conducted_by = ag.quality_auditor_id
          and b.status = 'completed'
          and b.scheduled_at >= p_from and b.scheduled_at < p_to
      )
  ),
  engagement_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from engaged_agents ag group by ag.quality_auditor_id
  ),
  coached_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from coached_agents ag group by ag.quality_auditor_id
  ),
  -- Growth% / New-Joiner Growth% (confirmed 2026-12-04): attainment-based
  -- (sum of actual revenue ÷ sum of target revenue, across coached agents
  -- with a resolvable target), SEGREGATED so an agent's revenue counts
  -- toward exactly one of the two, never both. See qa_coached_agent_revenue().
  car as (
    select * from qa_coached_agent_revenue(p_from, p_to)
  ),
  growth_sums as (
    select
      c.auditor_id,
      sum(c.actual_usd) filter (where not c.is_nj) as nonnj_actual,
      sum(c.target_usd) filter (where not c.is_nj) as nonnj_target,
      sum(c.actual_usd) filter (where c.is_nj) as nj_actual,
      sum(c.target_usd) filter (where c.is_nj) as nj_target
    from car c
    where c.target_usd is not null and c.target_usd > 0
    group by c.auditor_id
  ),
  -- revenue_now_usd / revenue_prior_usd / nj_revenue_now_usd / nj_revenue_prior_usd below
  -- are DISPLAY-ONLY now (this/last week's revenue among engaged agents) — since
  -- 2026-12-04 they no longer feed Growth%/New-Joiner Growth%'s SCORE, which is
  -- attainment-based off growth_sums (car) above instead. Kept exactly as before so
  -- any screen already showing "this week vs last week" revenue is unaffected.
  revenue_now as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, p_from, p_to)), 0) as rev
    from engaged_agents ag group by ag.quality_auditor_id
  ),
  revenue_prior as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, v_prior_from, p_from)), 0) as rev
    from engaged_agents ag group by ag.quality_auditor_id
  ),
  -- The bonus PAYOUT'S revenue base — coached agents only, strictly narrower than
  -- engaged_agents above. Current period only; there is no "growth" here, just the
  -- revenue the payout percentage is taken from.
  coached_revenue_now as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, p_from, p_to)), 0) as rev
    from coached_agents ag group by ag.quality_auditor_id
  ),
  new_joiner_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from engaged_agents ag
    join users u on u.id = ag.agent_id
    where u.employment_stage = 'active' and u.joining_date is not null
      and (p_from::date - u.joining_date) between 0 and 89
  ),
  nj_revenue_now as (
    select nj.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(nj.agent_id, p_from, p_to)), 0) as rev,
           count(*)::int as n
    from new_joiner_agents nj group by nj.quality_auditor_id
  ),
  nj_revenue_prior as (
    select nj.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(nj.agent_id, v_prior_from, p_from)), 0) as rev
    from new_joiner_agents nj group by nj.quality_auditor_id
  ),
  agent_recovery as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as was_red_yellow,
           count(*) filter (where later.status = 'green') as recovered
      from agents ag
      join lateral (
        select s.status from agent_status_log s
        where s.agent_id = ag.agent_id and s.period_end < p_from::date
        order by s.period_end desc limit 1
      ) early on true
      left join lateral (
        select s2.status from agent_status_log s2
        where s2.agent_id = ag.agent_id and s2.period_end < p_to::date
        order by s2.period_end desc limit 1
      ) later on true
      where early.status in ('red', 'yellow')
      group by ag.quality_auditor_id
  ),
  zero_seller as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as was_zero,
           count(*) filter (where later.is_zero_seller is false) as recovered
    from agents ag
    join lateral (
      select s.is_zero_seller from agent_weekly_sales s
      where s.agent_id = ag.agent_id and s.week_start < p_from::date
      order by s.week_start desc limit 1
    ) early on true
    left join lateral (
      select s2.is_zero_seller from agent_weekly_sales s2
      where s2.agent_id = ag.agent_id and s2.week_start < p_to::date
      order by s2.week_start desc limit 1
    ) later on true
    where early.is_zero_seller
    group by ag.quality_auditor_id
  ),
  pip_outcomes as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as concluded,
           count(*) filter (where pc.status = 'completed') as recovered
    from pip_candidates pc
    join agents ag on ag.agent_id = pc.agent_id
    where pc.status in ('completed', 'failed') and pc.updated_at >= v_month_start and pc.updated_at < v_month_end
    group by ag.quality_auditor_id
  ),
  -- Trainer side: every auditor's OWN cohorts (trainer_id = the auditor), generic — not
  -- hardcoded to any one person. Reuses the same cohort-based calculation qa_trainer_score()
  -- uses (schema_120, 2026-11-29) via the shared qa_trainer_cohort_raw() helper. A cohort
  -- that hasn't fully resolved yet (someone still mid-OJT/re-training) contributes nothing
  -- to this blend — same "wait for the batch to close" rule as the standalone report.
  -- has_activity is only true when at least one of this auditor's cohorts, started in this
  -- same window, has actually resolved — Jamil's own "if no training data that week, score
  -- on QA only" rule, now expressed at cohort granularity instead of a raw day count.
  trainer_cohorts as (
    select r.* from qa_trainer_cohort_raw(p_from, p_to) r
  ),
  trainer_score_calc as (
    select tc.trainer_id as auditor_id,
           (count(*) filter (where tc.unresolved_total = 0) > 0) as has_activity,
           avg(
             (
               select case when sum(x.w) > 0 then sum(x.w * x.v) / sum(x.w) else null end
               from (values
                 (v_w_cert, case when (tc.certified + tc.not_certified) > 0 then tc.certified::numeric / (tc.certified + tc.not_certified) * 100 else null end),
                 (v_w_trainer_rev, case when tc.revenue_target_usd > 0 then least(100, coalesce(tc.revenue_actual_usd, 0) / tc.revenue_target_usd * 100) else null end),
                 (v_w_discontinuation, case when (tc.certified + tc.not_certified + tc.discontinued) > 0 then 100 - (tc.discontinued::numeric / (tc.certified + tc.not_certified + tc.discontinued) * 100) else null end)
               ) as x(w, v)
               where x.v is not null
             )
           ) filter (where tc.unresolved_total = 0) as trainer_score
    from trainer_cohorts tc
    group by tc.trainer_id
  )
  select
    au.id,
    au.name,
    (select count(*) from agents ag2 where ag2.quality_auditor_id = au.id)::int as agents_assigned,
    coalesce(ac.n, 0) as audits_done,
    coalesce(at_.target, 0) as audit_target,
    case when coalesce(at_.target, 0) > 0 then round(coalesce(ac.n, 0)::numeric / at_.target * 100, 1) else null end as audit_pct,
    coalesce(cc.completed, 0) as coaching_completed,
    coalesce(cc.scheduled, 0) as coaching_scheduled,
    case when v_coaching_weekly_target is not null
         then round(least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks)::int else null end as coaching_target_total,
    case when v_coaching_weekly_target is not null and least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks > 0
         then round(coalesce(cc.completed, 0)::numeric / (least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks) * 100, 1)
         else null end as coaching_pct,
    coalesce(eng.n, 0) as engaged_agent_count,
    coalesce(coa.n, 0) as coached_agent_count,
    case when gs.nonnj_target > 0 then round(least(100, gs.nonnj_actual / gs.nonnj_target * 100), 1) else null end as sales_growth_pct,
    rn.rev as revenue_now_usd,
    rp.rev as revenue_prior_usd,
    coalesce(njn.n, 0) as new_joiner_count,
    case when gs.nj_target > 0 then round(least(100, gs.nj_actual / gs.nj_target * 100), 1) else null end as new_joiner_growth_pct,
    njn.rev as nj_revenue_now_usd,
    njp.rev as nj_revenue_prior_usd,
    crn.rev as coached_revenue_usd,
    case when ar.was_red_yellow > 0 then round(ar.recovered::numeric / ar.was_red_yellow * 100, 1) else null end as agent_recovery_pct,
    case when zs.was_zero > 0 then round(zs.recovered::numeric / zs.was_zero * 100, 1) else null end as zero_seller_recovery_pct,
    zs.was_zero::int as zero_seller_was_count,
    zs.recovered::int as zero_seller_recovered_count,
    case when po.concluded > 0 then round(po.recovered::numeric / po.concluded * 100, 1) else null end as pip_recovery_pct,
    coalesce(po.concluded, 0)::int as pip_concluded_this_month,
    qa.qa_score,
    coalesce(tsc.has_activity, false) as has_trainer_activity,
    tsc.trainer_score,
    case when tsc.has_activity and tsc.trainer_score is not null and qa.qa_score is not null
         then round((qa.qa_score + tsc.trainer_score) / 2, 1)
         else qa.qa_score end as total_score
  from auditors au
  left join agent_counts acnt on acnt.auditor_id = au.id
  left join audit_counts ac on ac.auditor_id = au.id
  left join audit_targets at_ on at_.auditor_id = au.id
  left join coaching_counts cc on cc.auditor_id = au.id
  left join engagement_counts eng on eng.auditor_id = au.id
  left join coached_counts coa on coa.auditor_id = au.id
  left join growth_sums gs on gs.auditor_id = au.id
  left join revenue_now rn on rn.auditor_id = au.id
  left join revenue_prior rp on rp.auditor_id = au.id
  left join nj_revenue_now njn on njn.auditor_id = au.id
  left join nj_revenue_prior njp on njp.auditor_id = au.id
  left join coached_revenue_now crn on crn.auditor_id = au.id
  left join agent_recovery ar on ar.auditor_id = au.id
  left join zero_seller zs on zs.auditor_id = au.id
  left join pip_outcomes po on po.auditor_id = au.id
  left join trainer_score_calc tsc on tsc.auditor_id = au.id
  left join lateral (
    select (
      select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
      from (values
        (v_w_audit, case when coalesce(at_.target, 0) > 0 then least(100, coalesce(ac.n, 0)::numeric / at_.target * 100) else null end),
        (v_w_coaching, case when v_coaching_weekly_target is not null and least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks > 0
             then least(100, coalesce(cc.completed, 0)::numeric / (least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks) * 100) else null end),
        -- Attainment-based, segregated (confirmed 2026-12-04 — supersedes the
        -- decline-mirrored week-over-week scale from 2026-12-01): each is
        -- already 0-100 (least(100, ...) at the source), so no mirroring or
        -- banding is needed here — revenue can't go negative the way a WoW %
        -- swing could.
        (v_w_growth, case when gs.nonnj_target > 0 then least(100, gs.nonnj_actual / gs.nonnj_target * 100) else null end),
        (v_w_nj, case when gs.nj_target > 0 then least(100, gs.nj_actual / gs.nj_target * 100) else null end),
        (v_w_recovery, case when ar.was_red_yellow > 0 then ar.recovered::numeric / ar.was_red_yellow * 100 else null end),
        (v_w_zero, case when zs.was_zero > 0 then zs.recovered::numeric / zs.was_zero * 100 else null end)
      ) as x(w, v)
      where x.v is not null
    ) as qa_score
  ) qa on true
  order by au.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_calibration_consistency(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(user_id uuid, user_name text, user_role text, sessions_scored integer, avg_abs_deviation numeric, avg_signed_deviation numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  with sessions as (
    select s.id from calibration_sessions s
     where s.status = 'closed' and s.scheduled_at >= p_from and s.scheduled_at < p_to
  ),
  session_stats as (
    select sc.session_id, coalesce(ca.aligned_score_percent, avg(sc.score_percent)) as baseline
      from calibration_scores sc
      join sessions s on s.id = sc.session_id
      left join calibration_alignment ca on ca.session_id = sc.session_id
     group by sc.session_id, ca.aligned_score_percent
    having count(*) >= 2
  ),
  deviations as (
    select sc.user_id, sc.score_percent - ss.baseline as dev
      from calibration_scores sc
      join session_stats ss on ss.session_id = sc.session_id
  )
  select
    u.id, u.name, u.role,
    count(*)::int as sessions_scored,
    round(avg(abs(d.dev)), 2) as avg_abs_deviation,
    round(avg(d.dev), 2) as avg_signed_deviation
    from deviations d
    join users u on u.id = d.user_id
   where (v_role <> 'qa_auditor' or p_view = 'team' or u.id = v_me)
   group by u.id, u.name, u.role
   order by avg_abs_deviation asc nulls last, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_calibration_session_overview(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(session_id uuid, title text, team_name text, site_name text, scheduled_at timestamp with time zone, status text, participants_count integer, scores_submitted_count integer, group_mean_score numeric, group_stddev numeric, score_range numeric, aligned_score_percent numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select
    s.id, coalesce(s.title, 'Calibration session'), s.team_name, s.site_name, s.scheduled_at, s.status,
    (select count(*)::int from calibration_participants p where p.session_id = s.id),
    (select count(*)::int from calibration_scores sc where sc.session_id = s.id),
    case when s.status = 'closed' then (select round(avg(sc.score_percent), 1) from calibration_scores sc where sc.session_id = s.id) end,
    case when s.status = 'closed' then (select round(stddev_pop(sc.score_percent), 1) from calibration_scores sc where sc.session_id = s.id) end,
    case when s.status = 'closed' then (select round(max(sc.score_percent) - min(sc.score_percent), 1) from calibration_scores sc where sc.session_id = s.id) end,
    (select ca.aligned_score_percent from calibration_alignment ca where ca.session_id = s.id)
    from calibration_sessions s
   where s.scheduled_at >= p_from and s.scheduled_at < p_to
     and (v_role <> 'qa_auditor' or p_view = 'team' or s.id in (select calibration_my_session_ids()))
   order by s.scheduled_at desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_call_duration_distribution(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text, p_team_name text DEFAULT NULL::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, slab text, slab_order integer, calls_done integer, total_minutes numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  with auditors as (
    select u.id, u.name from users u where u.role = 'qa_auditor' and u.is_active
      and (v_role <> 'qa_auditor' or p_view = 'team' or u.id = v_me)
  ),
  slabs(slab, slab_order, min_sec, max_sec) as (
    values
      ('Less than 1 minute', 1, 0::numeric, 60::numeric),
      ('1–3 minutes', 2, 60::numeric, 180::numeric),
      ('3–5 minutes', 3, 180::numeric, 300::numeric),
      ('5–8 minutes', 4, 300::numeric, 480::numeric),
      ('8–12 minutes', 5, 480::numeric, 720::numeric),
      ('12–20 minutes', 6, 720::numeric, 1200::numeric),
      ('More than 20 minutes', 7, 1200::numeric, null::numeric)
  ),
  grid as (
    select au.id as auditor_id, au.name as auditor_name, s.slab, s.slab_order
      from auditors au cross join slabs s
  ),
  durations as (
    select a.auditor_id, extract(epoch from (a.call_ended_at - a.call_started_at)) as secs
      from audits a
     where a.status = 'submitted' and a.audit_type = 'call' and a.check_mode = 'audit'
       and a.submitted_at >= p_from and a.submitted_at < p_to
       and a.call_started_at is not null and a.call_ended_at is not null
       and (p_team_name is null or exists (select 1 from users ag where ag.id = a.agent_id and ag.team_name = p_team_name))
  ),
  bucketed as (
    select d.auditor_id, s.slab, count(*)::int as n
      from durations d
      join slabs s on d.secs >= s.min_sec and (s.max_sec is null or d.secs < s.max_sec)
     group by d.auditor_id, s.slab
  ),
  auditor_totals as (
    select d.auditor_id, round(sum(d.secs) / 60.0, 1) as total_minutes
      from durations d
     group by d.auditor_id
  )
  select g.auditor_id, g.auditor_name, g.slab, g.slab_order, coalesce(b.n, 0), coalesce(t.total_minutes, 0)
    from grid g
    left join bucketed b on b.auditor_id = g.auditor_id and b.slab = g.slab
    left join auditor_totals t on t.auditor_id = g.auditor_id
   order by g.auditor_name, g.slab_order;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_channel_progress(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(channel text, agents_count integer, audits_done integer, audit_target integer, audits_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  with elig as (
    select u.id, case when u.employment_stage = 'ojt' then 'OJT' else u.team_name end as channel
      from users u
     where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
       and (
         (u.employment_stage = 'active' and (u.joining_date is null or u.joining_date < p_to::date))
         or (u.employment_stage = 'ojt' and (u.ojt_start_date is null or u.ojt_start_date < p_to::date))
       )
       and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
  ),
  channels as (
    select distinct elig.channel from elig where elig.channel is not null
  ),
  agents_count as (
    select elig.channel, count(*)::int as n from elig where elig.channel is not null group by elig.channel
  ),
  targets as (
    select e.channel, coalesce(sum(t.final_target), 0)::int as target
      from agent_weekly_audit_target t
      join elig e on e.id = t.agent_id
     where t.week_start >= p_from::date and t.week_start < p_to::date
     group by e.channel
  ),
  done as (
    -- check_mode = 'audit' — same fix as qa_auditor_ranking() above: a channel's "audits done"
    -- must not include Sample Checks.
    select e.channel, count(*)::int as n
      from audits a
      join elig e on e.id = a.agent_id
     where a.status = 'submitted' and a.check_mode = 'audit' and a.submitted_at >= p_from and a.submitted_at < p_to
     group by e.channel
  )
  select
    c.channel,
    coalesce(ac.n, 0),
    coalesce(d.n, 0),
    coalesce(tg.target, 0),
    case when coalesce(tg.target, 0) > 0
      then round(coalesce(d.n, 0)::numeric / tg.target * 100, 1)
      else null end
    from channels c
    left join agents_count ac on ac.channel = c.channel
    left join targets tg on tg.channel = c.channel
    left join done d on d.channel = c.channel
   order by c.channel;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_coaching_impact(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(briefing_id uuid, agent_id uuid, agent_name text, team_name text, site_name text, coaching_date timestamp with time zone, before_score numeric, after_score numeric, score_delta numeric, outcome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select
    b.id, u.id, u.name, u.team_name, u.site_name, b.scheduled_at,
    before_audit.score_percent,
    after_audit.score_percent,
    case when after_audit.score_percent is not null then after_audit.score_percent - before_audit.score_percent end,
    case when after_audit.score_percent is null then 'pending'
         when after_audit.score_percent > before_audit.score_percent then 'improved'
         when after_audit.score_percent < before_audit.score_percent then 'declined'
         else 'same' end
    from briefings b
    join users u on u.id = b.agent_id
    join audits before_audit on before_audit.id = b.audit_id
    left join lateral (
      select a2.score_percent
        from audits a2
       where a2.agent_id = b.agent_id and a2.status = 'submitted' and a2.submitted_at > b.scheduled_at
       order by a2.submitted_at asc
       limit 1
    ) after_audit on true
   where b.status = 'completed' and b.attended = true
     and b.scheduled_at >= p_from and b.scheduled_at < p_to
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by b.scheduled_at desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_contact_stage_distribution(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text, p_team_name text DEFAULT NULL::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, stage text, calls_done integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select a.auditor_id, u.name as auditor_name, coalesce(a.contact_stage, 'Not recorded') as stage, count(*)::int as calls_done
    from audits a
    join users u on u.id = a.auditor_id
   where a.status = 'submitted' and a.audit_type = 'call' and a.check_mode = 'audit'
     and a.submitted_at >= p_from and a.submitted_at < p_to
     and u.role = 'qa_auditor'
     and (v_role <> 'qa_auditor' or p_view = 'team' or a.auditor_id = v_me)
     and (p_team_name is null or exists (select 1 from users ag where ag.id = a.agent_id and ag.team_name = p_team_name))
   group by a.auditor_id, u.name, coalesce(a.contact_stage, 'Not recorded')
   order by u.name, calls_done desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_daily_activity(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, day date, audits_done integer, coaching_done integer, sample_checks_done integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_week date := sales_week_start(v_today);
  v_week_start_ts timestamptz := (v_week::timestamp at time zone 'Asia/Dhaka');
  v_tomorrow_ts timestamptz := ((v_today + 1)::timestamp at time zone 'Asia/Dhaka');
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  with auditors as (
    select u.id, u.name from users u where u.role = 'qa_auditor' and u.is_active
      and (v_role <> 'qa_auditor' or p_view = 'team' or u.id = v_me)
  ),
  days as (
    select generate_series(v_week::timestamp, v_today::timestamp, interval '1 day')::date as day
  ),
  grid as (
    select au.id as auditor_id, au.name as auditor_name, d.day
      from auditors au cross join days d
  ),
  audits_by_day as (
    select a.auditor_id, (a.submitted_at at time zone 'Asia/Dhaka')::date as day, count(*)::int as n
      from audits a
     where a.status = 'submitted' and a.check_mode = 'audit'
       and a.submitted_at >= v_week_start_ts and a.submitted_at < v_tomorrow_ts
     group by a.auditor_id, day
  ),
  sample_checks_by_day as (
    -- Either a standalone Sample Check, or an ordinary audit that had a
    -- Special Check campaign ticked on its own scorecard — one count per
    -- audit either way (exists(), not a join, so a multi-campaign audit
    -- is never double-counted).
    select x.auditor_id, x.day, count(*)::int as n
      from (
        select a.auditor_id, (a.submitted_at at time zone 'Asia/Dhaka')::date as day
          from audits a
         where a.status = 'submitted'
           and a.submitted_at >= v_week_start_ts and a.submitted_at < v_tomorrow_ts
           and (
             a.check_mode = 'sample_check'
             or exists (select 1 from audit_campaigns ac where ac.audit_id = a.id)
           )
      ) x
     group by x.auditor_id, x.day
  ),
  coaching_by_day as (
    select b.conducted_by as auditor_id, (b.scheduled_at at time zone 'Asia/Dhaka')::date as day, count(*)::int as n
      from briefings b
     where b.status = 'completed'
       and b.scheduled_at >= v_week_start_ts and b.scheduled_at < v_tomorrow_ts
     group by b.conducted_by, day
  )
  select g.auditor_id, g.auditor_name, g.day,
         coalesce(ad.n, 0), coalesce(cd.n, 0), coalesce(sd.n, 0)
    from grid g
    left join audits_by_day ad on ad.auditor_id = g.auditor_id and ad.day = g.day
    left join coaching_by_day cd on cd.auditor_id = g.auditor_id and cd.day = g.day
    left join sample_checks_by_day sd on sd.auditor_id = g.auditor_id and sd.day = g.day
   order by g.auditor_name, g.day;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_dm_coaching_payout(p_dm_id uuid, p_week_start date)
 RETURNS TABLE(dm_id uuid, dm_name text, week_start date, total_score numeric, coached_agent_count integer, coached_revenue_usd numeric, eligible boolean, floor_used numeric, payout_rate_pct numeric, payout_usd numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_week date := sales_week_start(p_week_start);
  v_week_start timestamptz := v_week::timestamptz;
  v_week_end timestamptz := (v_week + 7)::timestamptz;
  v_score record;
  v_rate numeric;
  v_revenue numeric := 0;
  v_count int := 0;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;

  select * into v_score from qa_dm_weekly_score(p_dm_id, v_week);

  select count(distinct agent_id), coalesce(sum(rev), 0) into v_count, v_revenue
    from (
      select ag.agent_id, agent_revenue_usd(ag.agent_id, v_week_start, v_week_end) as rev
      from (
        select distinct agent_id from dm_coaching_sessions
         where deputy_manager_id = p_dm_id and session_type in ('zero_seller', 'pip') and status = 'completed'
           and scheduled_at >= v_week_start and scheduled_at < v_week_end
      ) ag
    ) x;

  select t.revenue_share_pct into v_rate
    from dm_payout_tiers t
   where t.effective_to is null and t.tier_min_score <= v_score.total_score
   order by t.tier_min_score desc limit 1;

  return query
  select v_score.dm_id, v_score.dm_name, v_week,
         v_score.total_score, v_count, v_revenue,
         v_score.eligible, v_score.eligibility_floor,
         v_rate,
         case when v_score.eligible and v_rate is not null then round(v_rate / 100 * v_revenue, 2) else null end;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_dm_eligibility_score(p_dm_id uuid, p_month date)
 RETURNS TABLE(dm_id uuid, dm_name text, month date, ts3p_target_pct numeric, zero_seller_coaching_pct numeric, pip_coaching_pct numeric, reaudit_completion_pct numeric, total_score numeric, eligibility_floor numeric, eligible boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_month_start timestamptz := date_trunc('month', p_month)::timestamptz;
  v_month_end timestamptz := (date_trunc('month', p_month) + interval '1 month')::timestamptz;
  v_w_ts3p numeric; v_w_zero numeric; v_w_pip numeric; v_w_reaudit numeric; v_floor numeric;
  v_ts3p numeric; v_zero numeric; v_pip numeric; v_reaudit numeric;
  v_total numeric;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;
  -- No further self-scoping — 'qa_manager' (Deputy Manager) has always
  -- been this system's unrestricted role (CLAUDE.md §2), never a
  -- My-View/Team-View toggle the way 'qa_auditor' gets elsewhere.

  select w.w_ts3p_target, w.w_zero_seller_coaching, w.w_pip_coaching, w.w_reaudit_completion, w.eligibility_floor
    into v_w_ts3p, v_w_zero, v_w_pip, v_w_reaudit, v_floor
    from dm_scorecard_weights w where w.effective_to is null;

  v_ts3p := dm_ts3p_target_achievement(p_dm_id, p_month);
  v_zero := dm_coaching_component(p_dm_id, 'zero_seller', v_month_start, v_month_end);
  v_pip := dm_coaching_component(p_dm_id, 'pip', v_month_start, v_month_end);
  v_reaudit := dm_reaudit_completion_component(p_dm_id, v_month_start, v_month_end);

  v_total := (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values
      (v_w_ts3p, v_ts3p), (v_w_zero, v_zero), (v_w_pip, v_pip), (v_w_reaudit, v_reaudit)
    ) as x(w, v)
    where x.v is not null
  );

  return query
  select u.id, u.name, p_month,
         v_ts3p, v_zero, v_pip, v_reaudit,
         v_total, v_floor,
         (v_total is not null and v_total >= v_floor)
    from users u where u.id = p_dm_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_dm_payout(p_dm_id uuid, p_month date)
 RETURNS TABLE(dm_id uuid, dm_name text, month date, total_revenue_usd numeric, tier_earnings_usd numeric, underperformer_count integer, deduction_usd numeric, net_payout_usd numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_teams text[] := dm_owned_teams(p_dm_id, p_month::timestamptz);
  v_month_start date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_deduction numeric;
  v_week date;
  v_agent record;
  v_actual numeric; v_floor_sum numeric; v_vintage text; v_rate numeric;
  v_total_revenue numeric := 0; v_tier_earnings numeric := 0; v_underperformers int := 0;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;
  if array_length(v_teams, 1) is null then
    return query select p_dm_id, u.name, p_month, 0::numeric, 0::numeric, 0, 0::numeric, 0::numeric
                  from users u where u.id = p_dm_id;
    return;
  end if;

  select d.underperformer_deduction_usd into v_deduction
    from dm_payout_settings d where d.effective_to is null;

  for v_agent in
    -- Every agent currently tagged to one of the DM's teams, regardless of
    -- current active/employment_stage -- see migration comment above.
    select u.id, u.employment_stage, u.joining_date, u.team_name, u.is_active
    from users u
    where u.role = 'agent' and u.team_name = any(v_teams)
  loop
    v_actual := coalesce(agent_revenue_usd(v_agent.id, v_month_start::timestamptz, v_month_end::timestamptz), 0);

    -- A CURRENTLY INACTIVE agent with zero real revenue that month is
    -- skipped entirely -- there's no evidence they were even on this team
    -- during that specific month, so they shouldn't be charged as an
    -- underperformer for a month we can't confirm they worked. A
    -- CURRENTLY ACTIVE agent with zero revenue is still evaluated below,
    -- exactly as before -- genuinely selling nothing this month while
    -- still employed is a real underperformance signal, not a gap in data.
    if v_actual = 0 and not (v_agent.is_active and v_agent.employment_stage in ('ojt', 'active')) then
      continue;
    end if;

    v_floor_sum := 0;
    v_vintage := vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_month_start);

    for v_week in
      select distinct sales_week_start(d::date)
        from generate_series(v_month_start - 6, v_month_end - 1, interval '1 day') d
    loop
      -- majority-of-7-days rule: only count a week toward this month if
      -- 4+ of its 7 days fall inside [v_month_start, v_month_end).
      if (select count(*) from generate_series(v_week, v_week + 6, interval '1 day') d
           where d::date >= v_month_start and d::date < v_month_end) >= 4 then
        v_floor_sum := v_floor_sum + coalesce(qa_underperformer_weekly_threshold(
          vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_week), v_week
        ), 0);
      end if;
    end loop;

    v_total_revenue := v_total_revenue + v_actual;

    select t.manager_rate_pct into v_rate
      from dm_ts3p_tiers t
     where t.vintage_label = v_vintage and t.effective_to is null and t.monthly_min_rev_usd <= v_actual
     order by t.level desc
     limit 1;

    if v_rate is not null then
      v_tier_earnings := v_tier_earnings + v_actual * v_rate / 100;
    end if;

    if v_floor_sum > 0 and v_actual < v_floor_sum then
      v_underperformers := v_underperformers + 1;
    end if;
  end loop;

  return query
  select p_dm_id, u.name, p_month,
         round(v_total_revenue, 2),
         round(v_tier_earnings, 2),
         v_underperformers,
         round(v_underperformers * v_deduction, 2),
         round(greatest(0, v_tier_earnings - v_underperformers * v_deduction), 2)
    from users u where u.id = p_dm_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_dm_weekly_score(p_dm_id uuid, p_week_start date)
 RETURNS TABLE(dm_id uuid, dm_name text, week_start date, zero_seller_coaching_pct numeric, pip_coaching_pct numeric, reaudit_completion_pct numeric, total_score numeric, eligibility_floor numeric, eligible boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_week date := sales_week_start(p_week_start); -- snap to the Saturday, same defensiveness as every other weekly function
  v_week_start timestamptz := v_week::timestamptz;
  v_week_end timestamptz := (v_week + 7)::timestamptz;
  v_w_zero numeric; v_w_pip numeric; v_w_reaudit numeric; v_floor numeric;
  v_zero numeric; v_pip numeric; v_reaudit numeric;
  v_total numeric;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;

  select w.w_zero_seller_coaching, w.w_pip_coaching, w.w_reaudit_completion, w.eligibility_floor
    into v_w_zero, v_w_pip, v_w_reaudit, v_floor
    from dm_scorecard_weights w where w.effective_to is null;

  v_zero := dm_coaching_component(p_dm_id, 'zero_seller', v_week_start, v_week_end);
  v_pip := dm_coaching_component(p_dm_id, 'pip', v_week_start, v_week_end);
  v_reaudit := dm_reaudit_completion_component(p_dm_id, v_week_start, v_week_end);

  v_total := (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values (v_w_zero, v_zero), (v_w_pip, v_pip), (v_w_reaudit, v_reaudit)) as x(w, v)
    where x.v is not null
  );

  return query
  select u.id, u.name, v_week,
         v_zero, v_pip, v_reaudit,
         v_total, v_floor,
         (v_total is not null and v_total >= v_floor)
    from users u where u.id = p_dm_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_fatal_incident_overview(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(audit_id uuid, agent_id uuid, agent_name text, team_name text, site_name text, auditor_name text, submitted_at timestamp with time zone, fatal_parameters text[], lifetime_fatal_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select a.id, u.id, u.name, u.team_name, u.site_name, au.name, a.submitted_at,
         (select array_agg(fp.description order by fp.sort_order)
            from audit_fatal_results afr
            join fatal_parameters fp on fp.id = afr.fatal_parameter_id
           where afr.audit_id = a.id),
         (select count(*)::int
            from audits a2
           where a2.agent_id = a.agent_id and a2.status = 'submitted'
             and a2.check_mode = 'audit' and a2.critical_fail)
    from audits a
    join users u on u.id = a.agent_id
    left join users au on au.id = a.auditor_id
   where a.status = 'submitted' and a.critical_fail
     and a.submitted_at >= p_from and a.submitted_at < p_to
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by a.submitted_at desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_incentive_payouts(p_from timestamp with time zone, p_to timestamp with time zone, p_floor numeric DEFAULT NULL::numeric, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, total_score numeric, new_joiner_growth_pct numeric, sales_growth_pct numeric, audit_pct numeric, coaching_pct numeric, zero_seller_recovery_pct numeric, eligible boolean, floor_used numeric, coached_revenue_usd numeric, payout_rate_pct numeric, payout_bdt numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_floor numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;
  if p_floor is not null then
    v_floor := p_floor;
  else
    select s.eligibility_floor into v_floor from qa_incentive_settings s where s.effective_to is null;
  end if;

  return query
  select
    r.auditor_id, r.auditor_name, r.total_score,
    r.new_joiner_growth_pct, r.sales_growth_pct, r.audit_pct, r.coaching_pct, r.zero_seller_recovery_pct,
    (r.total_score is not null and r.total_score >= v_floor) as eligible,
    v_floor,
    r.coached_revenue_usd,
    tier.revenue_share_pct as payout_rate_pct,
    case when r.total_score is not null and r.total_score >= v_floor
         then round(coalesce(tier.revenue_share_pct, 0) / 100 * coalesce(r.coached_revenue_usd, 0) * v_bdt_per_usd, 1)
         else null end as payout_bdt
  from qa_auditor_ranking(p_from, p_to, p_view) r
  left join lateral (
    select pt.revenue_share_pct
    from qa_incentive_payout_tiers pt
    where pt.effective_to is null and pt.tier_min_score <= r.total_score
    order by pt.tier_min_score desc
    limit 1
  ) tier on true
  order by r.total_score desc nulls last, r.auditor_name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_parameter_coaching_list(p_view text DEFAULT 'team'::text, p_team_name text DEFAULT NULL::text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(parameter_id uuid, agent_id uuid, agent_name text, team_leader_name text, total_count integer, fail_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_from timestamptz := coalesce(p_from, (sales_week_start((now() at time zone 'Asia/Dhaka')::date)::timestamp at time zone 'Asia/Dhaka'));
  v_to timestamptz := coalesce(p_to, now());
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;
  if v_to <= v_from then
    raise exception 'The period''s end must be after its start.';
  end if;

  return query
  select apr.parameter_id, u.id, u.name, tl.name,
         count(*)::int as total_count,
         count(*) filter (where not apr.passed)::int as fail_count
    from audit_parameter_results apr
    join audits a on a.id = apr.audit_id
    join users u on u.id = a.agent_id
    left join users tl on tl.id = u.team_leader_id
   where a.status = 'submitted' and a.submitted_at >= v_from and a.submitted_at < v_to
     and (
       (v_role in ('super_admin', 'qa_manager', 'executive') and (p_team_name is null or u.team_name = p_team_name))
       or (v_role = 'qa_auditor' and (p_team_name is null or u.team_name = p_team_name) and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and a.agent_id in (select x from team_agent_ids() as x))
       or (v_role = 'manager' and a.agent_id in (select x from manager_chain_ids() as x))
     )
   group by apr.parameter_id, u.id, u.name, tl.name
  having count(*) filter (where not apr.passed) > 0
   order by apr.parameter_id, fail_count desc, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_pip_history_summary(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(cycle_id uuid, month date, suggested_count integer, excluded_count integer, approved_count integer, completed_count integer, failed_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select c.id, c.month,
         count(*) filter (where pc.status = 'suggested')::int,
         count(*) filter (where pc.status = 'excluded')::int,
         count(*) filter (where pc.status = 'approved')::int,
         count(*) filter (where pc.status = 'completed')::int,
         count(*) filter (where pc.status = 'failed')::int
    from pip_cycles c
    left join pip_candidates pc on pc.pip_cycle_id = c.id
    left join users u on u.id = pc.agent_id
   where (v_role <> 'qa_auditor' or p_view = 'team' or pc.agent_id is null or u.quality_auditor_id = v_me)
   group by c.id, c.month
   order by c.month desc
   limit 12;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_pip_live_progress(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(candidate_id uuid, agent_id uuid, agent_name text, team_leader_name text, site_name text, auditor_name text, cycle_month date, cycle_end_date date, target_usd numeric, achieved_usd numeric, days_left integer, run_rate_required_usd_per_day numeric, target_met boolean, last_sale_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_cycle record;
  v_start timestamptz;
  v_end_exclusive timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  select c.id, c.month, c.start_date, c.end_date into v_cycle
    from pip_cycles c
   where c.start_date <= v_today and c.end_date >= v_today
   order by c.start_date desc
   limit 1;
  if v_cycle.id is null then
    return;
  end if;

  v_start := (v_cycle.start_date::timestamp) at time zone 'Asia/Dhaka';
  v_end_exclusive := ((v_cycle.end_date + 1)::timestamp) at time zone 'Asia/Dhaka';

  return query
  select
    pc.id,
    pc.agent_id,
    u.name,
    tl.name,
    pc.site_name,
    qa.name,
    v_cycle.month,
    v_cycle.end_date,
    pc.target_revenue,
    achieved.rev,
    greatest(v_cycle.end_date - v_today, 0),
    case when pc.target_revenue is null or achieved.rev >= pc.target_revenue then null
      else round((pc.target_revenue - achieved.rev) / greatest(v_cycle.end_date - v_today, 1), 2) end,
    case when pc.target_revenue is null then null else achieved.rev >= pc.target_revenue end,
    zs.last_sale_date
    from pip_candidates pc
    join users u on u.id = pc.agent_id
    left join users tl on tl.id = u.team_leader_id
    left join users qa on qa.id = u.quality_auditor_id
    left join agent_zero_seller_status zs on zs.agent_id = pc.agent_id
    cross join lateral (select coalesce(agent_revenue_usd(pc.agent_id, v_start, least(now(), v_end_exclusive)), 0) as rev) achieved
   where pc.pip_cycle_id = v_cycle.id and pc.status = 'approved'
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by achieved.rev / nullif(pc.target_revenue, 0) asc nulls first, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_revenue_growth_by_channel(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(channel text, agents_count integer, revenue_now_usd numeric, revenue_prior_usd numeric, growth_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_prior_from timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  v_prior_from := p_from - (p_to - p_from);

  return query
  with elig as (
    select u.id, case when u.employment_stage = 'ojt' then 'OJT' else u.team_name end as channel
      from users u
     where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
       and (
         (u.employment_stage = 'active' and (u.joining_date is null or u.joining_date < p_to::date))
         or (u.employment_stage = 'ojt' and (u.ojt_start_date is null or u.ojt_start_date < p_to::date))
       )
       and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
  ),
  channels as (
    select distinct elig.channel from elig where elig.channel is not null
  ),
  agents_count as (
    select elig.channel, count(*)::int as n from elig where elig.channel is not null group by elig.channel
  ),
  now_rev as (
    select e.channel, coalesce(sum(agent_revenue_usd(e.id, p_from, p_to)), 0) as rev
      from elig e where e.channel is not null group by e.channel
  ),
  prior_rev as (
    select e.channel, coalesce(sum(agent_revenue_usd(e.id, v_prior_from, p_from)), 0) as rev
      from elig e where e.channel is not null group by e.channel
  )
  select
    c.channel,
    coalesce(ac.n, 0),
    coalesce(nr.rev, 0),
    coalesce(pr.rev, 0),
    case when coalesce(pr.rev, 0) > 0 then round((coalesce(nr.rev, 0) - pr.rev) / pr.rev * 100, 1) else null end
    from channels c
    left join agents_count ac on ac.channel = c.channel
    left join now_rev nr on nr.channel = c.channel
    left join prior_rev pr on pr.channel = c.channel
   order by c.channel;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_review_request_auditor_outcomes(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(auditor_id uuid, auditor_name text, filed_count integer, resolved_count integer, revised_count integer, no_change_count integer, revision_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select
    au.id, au.name,
    count(*)::int as filed_count,
    count(*) filter (where r.status = 'resolved')::int as resolved_count,
    count(*) filter (where r.final_outcome = 'revised')::int as revised_count,
    count(*) filter (where r.final_outcome = 'no_change')::int as no_change_count,
    case when count(*) filter (where r.final_outcome is not null) > 0
      then round(count(*) filter (where r.final_outcome = 'revised')::numeric / count(*) filter (where r.final_outcome is not null) * 100, 1)
      else null end as revision_pct
    from review_requests r
    join audits a on a.id = r.audit_id
    join users au on au.id = a.auditor_id
   where r.created_at >= p_from and r.created_at < p_to
     and (v_role <> 'qa_auditor' or p_view = 'team' or au.id = v_me)
   group by au.id, au.name
   order by revision_pct desc nulls last, filed_count desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_review_request_status_summary(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(request_id uuid, audit_id uuid, agent_id uuid, agent_name text, team_name text, site_name text, filer_role text, status text, held_by_name text, days_open integer, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select
    r.id, r.audit_id, u.id, u.name, u.team_name, u.site_name, r.filer_role, r.status,
    case when r.status = 'with_team_lead' then tl.name
         when r.status = 'with_qa_manager' then coalesce(asg.name, 'Unassigned')
         else null end,
    (extract(epoch from (now() - r.created_at)) / 86400)::int,
    r.created_at
    from review_requests r
    join users u on u.id = r.agent_id
    left join users tl on tl.id = u.team_leader_id
    left join users asg on asg.id = r.assigned_to
   where r.status <> 'resolved'
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by r.created_at asc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_review_request_team_lead_outcomes(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(team_lead_id uuid, team_lead_name text, decided_count integer, upheld_count integer, escalated_count integer, upheld_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select
    tl.id, tl.name,
    count(*)::int as decided_count,
    count(*) filter (where r.team_lead_decision = 'upheld')::int as upheld_count,
    count(*) filter (where r.team_lead_decision = 'escalated')::int as escalated_count,
    round(count(*) filter (where r.team_lead_decision = 'upheld')::numeric / count(*) * 100, 1) as upheld_pct
    from review_requests r
    join users u on u.id = r.agent_id
    join users tl on tl.id = r.team_lead_decided_by
   where r.team_lead_decision is not null
     and r.team_lead_decided_at >= p_from and r.team_lead_decided_at < p_to
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   group by tl.id, tl.name
   order by decided_count desc, tl.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_rubric_fail_trend_history(p_weeks integer DEFAULT 8, p_view text DEFAULT 'team'::text, p_team_name text DEFAULT NULL::text)
 RETURNS TABLE(parameter_id uuid, week_start date, total_scored integer, total_failed integer, fail_rate_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_weeks int := greatest(1, least(coalesce(p_weeks, 8), 26));
  v_oldest_week date;
  v_from timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  v_oldest_week := sales_week_start((now() at time zone 'Asia/Dhaka')::date) - (v_weeks - 1) * 7;
  v_from := (v_oldest_week::timestamp at time zone 'Asia/Dhaka');

  return query
  with scoped as (
    select apr.parameter_id, apr.passed,
           sales_week_start((a.submitted_at at time zone 'Asia/Dhaka')::date) as wk
      from audit_parameter_results apr
      join audits a on a.id = apr.audit_id
      join users u on u.id = a.agent_id
     where a.status = 'submitted' and a.submitted_at >= v_from and a.submitted_at < now()
       and (
         (v_role in ('super_admin', 'qa_manager', 'executive') and (p_team_name is null or u.team_name = p_team_name))
         or (v_role = 'qa_auditor' and (p_team_name is null or u.team_name = p_team_name) and (p_view = 'team' or u.quality_auditor_id = v_me))
         or (v_role = 'team_lead' and a.agent_id in (select x from team_agent_ids() as x))
         or (v_role = 'manager' and a.agent_id in (select x from manager_chain_ids() as x))
       )
  )
  select s.parameter_id, s.wk, count(*)::int, count(*) filter (where not s.passed)::int,
         round(count(*) filter (where not s.passed)::numeric / count(*) * 100, 1)
    from scoped s
   group by s.parameter_id, s.wk
   order by s.parameter_id, s.wk;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_rubric_fail_trends(p_from timestamp with time zone, p_to timestamp with time zone, p_view text DEFAULT 'team'::text, p_team_name text DEFAULT NULL::text)
 RETURNS TABLE(parameter_id uuid, parameter_name text, category_id uuid, category_name text, rubric_name text, total_scored integer, total_failed integer, fail_rate_pct numeric, prior_total_scored integer, prior_total_failed integer, prior_fail_rate_pct numeric, trend_pct_points numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_prior_from timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  v_prior_from := p_from - (p_to - p_from);

  return query
  with scoped_now as (
    select apr.parameter_id, apr.passed
      from audit_parameter_results apr
      join audits a on a.id = apr.audit_id
      join users u on u.id = a.agent_id
     where a.status = 'submitted' and a.submitted_at >= p_from and a.submitted_at < p_to
       and (
         (v_role in ('super_admin', 'qa_manager', 'executive') and (p_team_name is null or u.team_name = p_team_name))
         or (v_role = 'qa_auditor' and (p_team_name is null or u.team_name = p_team_name) and (p_view = 'team' or u.quality_auditor_id = v_me))
         or (v_role = 'team_lead' and a.agent_id in (select x from team_agent_ids() as x))
         or (v_role = 'manager' and a.agent_id in (select x from manager_chain_ids() as x))
       )
  ),
  scoped_prior as (
    select apr.parameter_id, apr.passed
      from audit_parameter_results apr
      join audits a on a.id = apr.audit_id
      join users u on u.id = a.agent_id
     where a.status = 'submitted' and a.submitted_at >= v_prior_from and a.submitted_at < p_from
       and (
         (v_role in ('super_admin', 'qa_manager', 'executive') and (p_team_name is null or u.team_name = p_team_name))
         or (v_role = 'qa_auditor' and (p_team_name is null or u.team_name = p_team_name) and (p_view = 'team' or u.quality_auditor_id = v_me))
         or (v_role = 'team_lead' and a.agent_id in (select x from team_agent_ids() as x))
         or (v_role = 'manager' and a.agent_id in (select x from manager_chain_ids() as x))
       )
  ),
  now_agg as (
    select sn.parameter_id, count(*)::int as total, count(*) filter (where not sn.passed)::int as failed
      from scoped_now sn group by sn.parameter_id
  ),
  prior_agg as (
    select sp.parameter_id, count(*)::int as total, count(*) filter (where not sp.passed)::int as failed
      from scoped_prior sp group by sp.parameter_id
  )
  select
    rp.id,
    rp.name,
    rc.id,
    rc.name,
    r.name,
    na.total,
    na.failed,
    round(na.failed::numeric / na.total * 100, 1),
    coalesce(pa.total, 0),
    coalesce(pa.failed, 0),
    case when coalesce(pa.total, 0) > 0 then round(pa.failed::numeric / pa.total * 100, 1) else null end,
    case when coalesce(pa.total, 0) > 0
         then round((na.failed::numeric / na.total * 100) - (pa.failed::numeric / pa.total * 100), 1)
         else null end
    from now_agg na
    join rubric_parameters rp on rp.id = na.parameter_id
    join rubric_categories rc on rc.id = rp.category_id
    join rubrics r on r.id = rc.rubric_id
    left join prior_agg pa on pa.parameter_id = na.parameter_id
   order by (na.failed::numeric / na.total) desc, na.total desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_ryg_breakdown(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(agent_id uuid, agent_name text, team_name text, site_name text, status text, avg_audit_score numeric, critical_fatal_count integer, period_end date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select u.id, u.name, u.team_name, u.site_name,
         coalesce(s.status, 'unrated'), s.avg_audit_score, coalesce(s.critical_fatal_count, 0), s.period_end
    from users u
    left join agent_current_status s on s.agent_id = u.id
   where u.role = 'agent' and u.is_active and u.employment_stage = 'active'
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by case coalesce(s.status, 'unrated') when 'red' then 1 when 'unrated' then 2 when 'yellow' then 3 when 'green' then 4 else 5 end, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_trainer_score(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(trainer_id uuid, trainer_name text, cohort_start date, trainees_total integer, eligible_total integer, unresolved_total integer, certified integer, not_certified integer, discontinued integer, certification_pct numeric, attrition_pct numeric, revenue_target_usd numeric, revenue_actual_usd numeric, revenue_achievement_pct numeric, trainer_score numeric, eligible boolean, floor_used numeric, revenue_share_pct numeric, estimated_incentive_bdt numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_w_cert numeric; v_w_rev numeric; v_w_disc numeric;
  v_floor numeric; v_share_pct numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;

  select tw.w_certification, tw.w_revenue, tw.w_discontinuation into v_w_cert, v_w_rev, v_w_disc
    from qa_trainer_weights tw where tw.effective_to is null;
  select s.eligibility_floor, s.trainer_revenue_share_pct into v_floor, v_share_pct
    from qa_incentive_settings s where s.effective_to is null;

  return query
  select
    r.trainer_id, u.name, r.cohort_start,
    r.trainees_total, r.eligible_total, r.unresolved_total,
    r.certified, r.not_certified, r.discontinued,
    case when (r.certified + r.not_certified) > 0 then round(r.certified::numeric / (r.certified + r.not_certified) * 100, 1) else null end,
    case when (r.certified + r.not_certified + r.discontinued) > 0 then round(r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100, 1) else null end,
    r.revenue_target_usd, r.revenue_actual_usd,
    case when r.revenue_target_usd > 0 then round(least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100), 1) else null end,
    sc.score,
    (r.unresolved_total = 0 and sc.score >= v_floor) as eligible,
    v_floor,
    v_share_pct,
    case
      when r.unresolved_total = 0 and sc.score >= v_floor
        then round(coalesce(r.revenue_actual_usd, 0) * v_bdt_per_usd * v_share_pct / 100, 1)
      when r.unresolved_total = 0 then 0
      else null
    end as estimated_incentive_bdt
  from qa_trainer_cohort_raw(p_from, p_to) r
  join users u on u.id = r.trainer_id
  cross join lateral (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end as score
    from (values
      (v_w_cert, case when (r.certified + r.not_certified) > 0 then r.certified::numeric / (r.certified + r.not_certified) * 100 else null end),
      (v_w_rev, case when r.revenue_target_usd > 0 then least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100) else null end),
      (v_w_disc, case when (r.certified + r.not_certified + r.discontinued) > 0 then 100 - (r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100) else null end)
    ) as x(w, v)
    where x.v is not null
  ) sc
  order by r.cohort_start desc, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.qa_zero_seller_overview(p_view text DEFAULT 'team'::text)
 RETURNS TABLE(agent_id uuid, agent_name text, team_name text, site_name text, current_streak_weeks integer, streak_start_week date, last_sale_date date, vintage_label text, vintage_days integer, days_since_last_sale integer, last_sale_revenue_usd numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_last_week date := sales_week_start(v_today) - 7;
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select u.id, u.name, u.team_name, u.site_name, z.current_streak_weeks, z.streak_start_week, z.last_sale_date,
         vintage_slab_for(u.employment_stage, u.joining_date, v_today),
         case when u.employment_stage in ('ojt', 're_training') or u.joining_date is null then null
              else (v_today - u.joining_date) end,
         case when z.last_sale_date is null then null else (v_today - z.last_sale_date) end,
         case when z.last_sale_date is null then null
              else coalesce(agent_revenue_usd(
                     u.id,
                     (z.last_sale_date::timestamp) at time zone 'Asia/Dhaka',
                     ((z.last_sale_date + 1)::timestamp) at time zone 'Asia/Dhaka'
                   ), 0)
         end
    from agent_zero_seller_status z
    join users u on u.id = z.agent_id
   where z.current_streak_weeks > 0
     and u.role = 'agent' and u.is_active and u.employment_stage = 'active'
     -- Same rule as qa_agent_queue() (schema_104): don't surface a streak for a team with no
     -- configured revenue target — $0 there isn't a signal of anything. vintage_label_for_week(),
     -- not vintage_slab_for() — the correct "as of a specific past week" lookup revenue_target_for()
     -- itself expects (§9 Part 1), not today's display label used elsewhere in this function.
     and revenue_target_for(false, vintage_label_for_week(u.employment_stage, u.joining_date, v_last_week), u.team_name, v_last_week) is not null
     and (v_role <> 'qa_auditor' or p_view = 'team' or u.quality_auditor_id = v_me)
   order by z.current_streak_weeks desc, u.name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.raw_audit_export_failed_parameters(p_from timestamp with time zone, p_to timestamp with time zone, p_manager_id uuid DEFAULT NULL::uuid, p_view text DEFAULT 'mine'::text)
 RETURNS TABLE(audit_id uuid, agent_name text, parameter_name text, points_lost numeric, feedback text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_scope uuid[] := raw_audit_export_scope(p_manager_id, p_view);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;

  return query
  select a.id, u.name, rp.name, rp.points, apr.feedback
    from audit_parameter_results apr
    join audits a on a.id = apr.audit_id
    join users u on u.id = a.agent_id
    join rubric_parameters rp on rp.id = apr.parameter_id
   where apr.passed = false
     and a.status = 'submitted' and a.check_mode = 'audit' and a.superseded_by is null
     and a.submitted_at >= p_from and a.submitted_at < p_to
     and (v_scope is null or a.agent_id = any(v_scope))
   order by a.submitted_at desc, a.id desc, rp.sort_order;
end;
$function$;
CREATE OR REPLACE FUNCTION public.raw_audit_export_scope(p_manager_id uuid, p_view text DEFAULT 'mine'::text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role in ('super_admin', 'qa_manager', 'executive') then
    if p_manager_id is null then
      return null; -- no restriction: every agent
    end if;
    return (select coalesce(array_agg(c), '{}') from manager_chain_ids(p_manager_id) c);
  end if;

  if v_role = 'qa_auditor' then
    if p_manager_id is not null then
      return (
        select coalesce(array_agg(chain.id), '{}')
        from (
          with recursive c as (
            select u.id from users u where u.manager_id = p_manager_id and u.role = 'team_lead'
            union
            select u.id from users u join c on u.team_leader_id = c.id
          )
          select id from c
        ) chain
      );
    end if;
    if p_view = 'mine' then
      return (select coalesce(array_agg(u.id), '{}') from users u where u.quality_auditor_id = v_me and u.role = 'agent');
    end if;
    return null; -- team view: unrestricted
  end if;

  if v_role = 'manager' then
    return (select coalesce(array_agg(c), '{}') from manager_chain_ids(null) c);
  end if;

  if v_role = 'team_lead' then
    return (select coalesce(array_agg(c), '{}') from team_agent_ids(null) c);
  end if;

  return '{}'::uuid[]; -- any other role: nothing
end;
$function$;
CREATE OR REPLACE FUNCTION public.raw_audit_export_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_manager_id uuid DEFAULT NULL::uuid, p_view text DEFAULT 'mine'::text)
 RETURNS TABLE(audit_id uuid, audit_type text, rubric_name text, agent_name text, agent_emp_id text, team_name text, site_name text, vintage_label text, auditor_name text, call_started_at timestamp with time zone, call_duration_minutes numeric, crm_lead_id text, call_status text, score_percent numeric, passed boolean, critical_fail boolean, fatal_count integer, fatal_summary text, overall_feedback text, submitted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_scope uuid[] := raw_audit_export_scope(p_manager_id, p_view);
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;

  return query
  select a.id, a.audit_type,
         r.name || ' (v' || r.version || ')',
         u.name, u.emp_id, u.team_name, u.site_name,
         vintage_slab_for(u.employment_stage, u.joining_date, (now() at time zone 'Asia/Dhaka')::date),
         au.name,
         a.call_started_at,
         case when a.call_started_at is not null and a.call_ended_at is not null
              then round(extract(epoch from (a.call_ended_at - a.call_started_at)) / 60.0, 1) end,
         a.crm_lead_id, a.call_status,
         a.score_percent, a.passed, a.critical_fail,
         (select count(*) from audit_fatal_results f where f.audit_id = a.id)::int,
         (select string_agg(fp.description || coalesce(' — ' || f.feedback, ''), ' | ' order by fp.sort_order)
            from audit_fatal_results f join fatal_parameters fp on fp.id = f.fatal_parameter_id
           where f.audit_id = a.id),
         a.overall_feedback,
         a.submitted_at
    from audits a
    join users u on u.id = a.agent_id
    left join users au on au.id = a.auditor_id
    left join rubrics r on r.id = a.rubric_id
   where a.status = 'submitted' and a.check_mode = 'audit' and a.superseded_by is null
     and a.submitted_at >= p_from and a.submitted_at < p_to
     and (v_scope is null or a.agent_id = any(v_scope))
   order by a.submitted_at desc, a.id desc;
end;
$function$;
CREATE OR REPLACE FUNCTION public.repeat_mistake_report(p_parameter_id uuid DEFAULT NULL::uuid, p_view text DEFAULT 'team'::text)
 RETURNS TABLE(agent_id uuid, agent_name text, team_name text, site_name text, team_leader_name text, parameter_id uuid, parameter_name text, fail_count integer, status text, first_flagged_at timestamp with time zone, last_checked_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
begin
  if v_role not in ('super_admin', 'qa_manager', 'executive', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  return query
  select crm.agent_id, u.name, u.team_name, u.site_name, tl.name,
         crm.parameter_id, rp.name,
         crm.fail_count, crm.status, crm.first_flagged_at, crm.last_checked_at
  from capa_repeat_mistakes crm
  join users u on u.id = crm.agent_id
  left join users tl on tl.id = u.team_leader_id
  join rubric_parameters rp on rp.id = crm.parameter_id
  where (p_parameter_id is null or crm.parameter_id = p_parameter_id)
    and (
      v_role in ('super_admin', 'qa_manager', 'executive')
      or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
      or (v_role = 'team_lead' and crm.agent_id in (select a from team_agent_ids() as a))
      or (v_role = 'manager' and crm.agent_id in (select a from manager_chain_ids() as a))
    )
  order by crm.fail_count desc, crm.status, u.name, crm.id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.team_agent_ids(p_team_lead_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller uuid := current_app_user_id();
  v_role text := current_app_role();
  v_target uuid := coalesce(p_team_lead_id, current_app_user_id());
begin
  if v_target is null then
    return;
  end if;

  if v_target is distinct from v_caller and coalesce(v_role, '') not in ('super_admin', 'qa_manager', 'executive') then
    return;
  end if;

  return query
  select u.id
  from users u
  where u.team_leader_id = v_target
    and u.role = 'agent';
end;
$function$;

-- ── SELECT-only RLS policies ────────────────────────────────────────
ALTER POLICY "agent_revenue_transactions_select_qa" ON agent_revenue_transactions USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "agent_status_log_select_qa" ON agent_status_log USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "agent_weekly_audit_target_select_qa" ON agent_weekly_audit_target USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "agent_weekly_sales_select_qa" ON agent_weekly_sales USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "agent_zero_seller_status_select_qa" ON agent_zero_seller_status USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "audit_log_select_admin" ON audit_log USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "audit_result_views_select_qa" ON audit_result_views USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "audit_target_rules_select" ON audit_target_rules USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "audits_select_qa" ON audits USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "briefings_select_qa_unrestricted" ON briefings USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "calibration_participants_select_admin" ON calibration_participants USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "calibration_sessions_select_admin" ON calibration_sessions USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "campaign_check_types_select" ON campaign_check_types USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text, 'team_lead'::text, 'manager'::text])));
ALTER POLICY "campaign_check_values_select" ON campaign_check_values USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text, 'team_lead'::text, 'manager'::text])));
ALTER POLICY "campaigns_select" ON campaigns USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text, 'team_lead'::text, 'manager'::text])));
ALTER POLICY "capa_repeat_mistakes_select_qa" ON capa_repeat_mistakes USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "dm_coaching_sessions_select" ON dm_coaching_sessions USING (((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])) OR (deputy_manager_id = current_app_user_id())));
ALTER POLICY "dm_ts3p_tiers_select" ON dm_ts3p_tiers USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text, 'manager'::text, 'team_lead'::text])));
ALTER POLICY "holidays_select" ON holidays USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "ojt_status_history_select_qa" ON ojt_status_history USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_candidates_select_qa" ON pip_candidates USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_cycles_select_qa" ON pip_cycles USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_manager_requests_select_qa" ON pip_manager_requests USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_policies_select_qa" ON pip_policies USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_termination_flags_select_qa" ON pip_termination_flags USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "pip_tl_feedback_select_qa" ON pip_tl_feedback USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "qa_coaching_targets_select_qa" ON qa_coaching_targets USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "qa_impact_weights_select_qa" ON qa_impact_weights USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "revenue_sync_state_select" ON revenue_sync_state USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "revenue_target_rules_select" ON revenue_target_rules USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "review_requests_select_admin" ON review_requests USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text])));
ALTER POLICY "users_select_qa_roles" ON users USING ((current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text, 'qa_auditor'::text])));
ALTER POLICY "users_select_self" ON users USING (((auth_id = auth.uid()) OR (team_leader_id = current_app_user_id()) OR (quality_auditor_id = current_app_user_id()) OR (current_app_role() = ANY (ARRAY['super_admin'::text, 'qa_manager'::text, 'executive'::text]))));

commit;

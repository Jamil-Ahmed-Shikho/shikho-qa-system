-- ============================================================
-- SHIKHO QA AUDIT MANAGEMENT SYSTEM
-- schema_123 — Sales Excellence rebrand: role-label text only (2026-12-03)
--
-- Jamil's department was renamed Quality & Compliance / Tele-sales QA ->
-- Sales Excellence (effective 2026-12-02); QA Manager -> Deputy Manager,
-- QA Auditor -> Sales Coach (same people, same reporting lines, same
-- access — "role and work is same just rebranded"). The TypeScript side
-- (display labels, headings, error messages, emails) was already renamed
-- separately; this migration does the same for every live database
-- function whose own error/validation text names the old role labels.
--
-- Every function below is reproduced EXACTLY as it is live today
-- (pg_get_functiondef, not reconstructed from migration history) with
-- ONLY the role-name text swapped — no logic, no signature, nothing else
-- changed. Role VALUES ('qa_manager', 'qa_auditor', status keys like
-- 'with_qa_manager', etc.) are untouched everywhere, only inside this
-- file too — only the human-readable phrases "QA Manager"/"QA Auditor"/
-- "QA staff"/"QA team" (and their plurals) are replaced.
-- ============================================================

-- reorder_campaign_check_types()
CREATE OR REPLACE FUNCTION public.reorder_campaign_check_types(p_campaign_id uuid, p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only Super Admin / Deputy Manager can manage special checks.';
  end if;
  if coalesce(array_length(p_ids, 1), 0) <> (select count(*) from campaign_check_types where campaign_id = p_campaign_id)
     or (select count(distinct i) from unnest(p_ids) i) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from campaign_check_types t where t.id = i and t.campaign_id = p_campaign_id)) then
    raise exception 'The list changed while you were reordering — reload the page and try again.';
  end if;
  update campaign_check_types t set sort_order = o.ord
    from unnest(p_ids) with ordinality as o(id, ord) where t.id = o.id;
end;
$function$;

-- reorder_campaign_check_values()
CREATE OR REPLACE FUNCTION public.reorder_campaign_check_values(p_check_type_id uuid, p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only Super Admin / Deputy Manager can manage special checks.';
  end if;
  if coalesce(array_length(p_ids, 1), 0) <> (select count(*) from campaign_check_values where check_type_id = p_check_type_id)
     or (select count(distinct i) from unnest(p_ids) i) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from campaign_check_values v where v.id = i and v.check_type_id = p_check_type_id)) then
    raise exception 'The list changed while you were reordering — reload the page and try again.';
  end if;
  update campaign_check_values v set sort_order = o.ord
    from unnest(p_ids) with ordinality as o(id, ord) where v.id = o.id;
end;
$function$;

-- set_vintage_slabs()
CREATE OR REPLACE FUNCTION public.set_vintage_slabs(p_slabs jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_row jsonb;
  v_prev_max int := -1;
  v_prev_open boolean := false;
  v_n int := 0;
  v_label text;
  v_min int;
  v_max int;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change the vintage slabs.';
  end if;
  if p_slabs is null or jsonb_typeof(p_slabs) <> 'array' or jsonb_array_length(p_slabs) = 0 then
    raise exception 'Provide at least one slab.';
  end if;

  -- Validate: sorted by min_days, starting at 0, contiguous, last one open.
  for v_row in select value from jsonb_array_elements(p_slabs) order by (value->>'min_days')::int loop
    v_label := btrim(coalesce(v_row->>'label', ''));
    v_min := (v_row->>'min_days')::int;
    v_max := nullif(v_row->>'max_days', '')::int;
    if v_label = '' or v_label = 'OJT' then raise exception 'Each slab needs a label ("OJT" is reserved).'; end if;
    if v_prev_open then raise exception 'Only the last slab may be open-ended.'; end if;
    if v_min is null or v_min <> v_prev_max + 1 then
      raise exception 'Slabs must start at day 0 and follow each other with no gap or overlap (problem at "%").', v_label;
    end if;
    if v_max is not null and v_max < v_min then raise exception 'Slab "%" ends before it starts.', v_label; end if;
    v_prev_open := (v_max is null);
    v_prev_max := coalesce(v_max, v_min);
    v_n := v_n + 1;
  end loop;
  if not v_prev_open then raise exception 'The last slab must be open-ended (no max_days).'; end if;

  -- Close the current day-count slabs (OJT stays), open the new set — atomically.
  update vintage_slabs set effective_to = now() where effective_to is null and min_days is not null;

  insert into vintage_slabs (label, min_days, max_days, sort_order, created_by)
  select btrim(value->>'label'), (value->>'min_days')::int, nullif(value->>'max_days', '')::int,
         row_number() over (order by (value->>'min_days')::int), current_app_user_id()
    from jsonb_array_elements(p_slabs);

  return v_n;
end;
$function$;

-- create_pip_cycle()
CREATE OR REPLACE FUNCTION public.create_pip_cycle(p_month date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_first date := date_trunc('month', p_month)::date;
  v_first_sat date;
  v_start date;
  v_policy pip_policies%rowtype;
  v_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can create a PIP cycle.';
  end if;
  select * into v_policy from pip_policies where effective_to is null;
  if not found then raise exception 'There is no current PIP policy.'; end if;
  if exists (select 1 from pip_cycles where month = v_first) then
    raise exception 'A PIP cycle already exists for %.', to_char(v_first, 'FMMonth YYYY');
  end if;

  v_first_sat := v_first + ((6 - extract(dow from v_first)::int + 7) % 7);
  v_start := v_first_sat + 7;   -- the 2nd Saturday

  insert into pip_cycles (policy_id, month, start_date, end_date, created_by)
  values (v_policy.id, v_first, v_start, v_start + v_policy.duration_weeks * 7 - 1, current_app_user_id())
  returning id into v_id;
  return v_id;
end $function$;

-- generate_pip_candidates()
CREATE OR REPLACE FUNCTION public.generate_pip_candidates(p_cycle_id uuid, p_acknowledge_partial_revenue boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cycle pip_cycles%rowtype;
  v_policy pip_policies%rowtype;
  v_w_start date;
  v_w_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_events bigint;
  v_attributed bigint;
  v_share numeric;
  v_inserted int;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can generate PIP suggestions.';
  end if;
  select * into v_cycle from pip_cycles where id = p_cycle_id;
  if not found then raise exception 'That PIP cycle does not exist.'; end if;
  select * into v_policy from pip_policies where id = v_cycle.policy_id;

  if exists (select 1 from pip_candidates where pip_cycle_id = p_cycle_id) then
    raise exception 'Suggestions were already generated for this cycle.';
  end if;

  v_w_start := (v_cycle.month - interval '1 month')::date;
  v_w_end := v_cycle.month - 1;
  v_from := (v_w_start::timestamp) at time zone 'Asia/Dhaka';
  v_to := (v_cycle.month::timestamp) at time zone 'Asia/Dhaka';

  select count(*), count(*) filter (where agent_id is not null) into v_events, v_attributed
    from agent_revenue_transactions where purchase_created_at >= v_from and purchase_created_at < v_to;
  v_share := case when v_events = 0 then 0 else round(100.0 * v_attributed / v_events, 1) end;
  if not coalesce(p_acknowledge_partial_revenue, false) then
    raise exception 'Only % %% of the % sales in this window are matched to an agent; the rest count for nobody, so agents can look lower than they really are. Confirm you understand this to continue.', v_share, v_events;
  end if;

  with revenue as (
    select a.id as agent_id, a.team_name, a.site_name, a.joining_date,
           (v_cycle.start_date - (
              a.joining_date + case when extract(dow from a.joining_date)::int = 6 then 0
                                     else (6 - extract(dow from a.joining_date)::int + 7) % 7 end
            )) / 7 as tenure_weeks,
           coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0) as rev
      from users a
      left join agent_revenue_transactions t
        on t.agent_id = a.id and t.purchase_created_at >= v_from and t.purchase_created_at < v_to
     where a.role = 'agent' and a.is_active and a.employment_stage = 'active'
       and a.joining_date is not null
       and a.team_name = any(v_policy.scoped_teams)
       and not exists (
         select 1 from pip_candidates pc join pip_cycles c on c.id = pc.pip_cycle_id
          where pc.agent_id = a.id and pc.status = 'approved' and c.end_date >= v_cycle.start_date)
     group by a.id, a.team_name, a.site_name, a.joining_date
  ),
  eligible as (
    select * from revenue where tenure_weeks >= v_policy.vintage_min_weeks
  ),
  ranked as (
    select e.*, row_number() over (partition by e.team_name, coalesce(e.site_name, '(no site)') order by e.rev asc, e.agent_id) as rn
      from eligible e
     where e.rev < v_policy.revenue_benchmark
  ),
  ins as (
    insert into pip_candidates (pip_cycle_id, agent_id, team_name, site_name, revenue_at_selection, revenue_unit_used,
                                revenue_window_start, revenue_window_end, vintage_weeks_at_selection, target_revenue, status)
    select p_cycle_id, agent_id, team_name, site_name, round(rev, 2), 'USD', v_w_start, v_w_end,
           tenure_weeks, v_policy.target_revenue, 'suggested'
      from ranked where rn <= v_policy.bottom_n_per_site
    returning 1
  )
  select count(*) into v_inserted from ins;

  return jsonb_build_object('inserted', v_inserted, 'attributed_share_pct', v_share, 'sales_in_window', v_events,
                            'window_start', v_w_start, 'window_end', v_w_end);
end $function$;

-- flag_reaudit()
CREATE OR REPLACE FUNCTION public.flag_reaudit(p_audit_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_a audits%rowtype;
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    raise exception 'Only Sales Excellence staff can flag an audit for re-audit.';
  end if;
  select * into v_a from audits where id = p_audit_id;
  if not found then raise exception 'That audit does not exist.'; end if;
  if v_role = 'qa_auditor' and v_a.auditor_id is distinct from current_app_user_id() then
    raise exception 'You can only flag audits you conducted.';
  end if;
  if v_a.status = 'draft' then raise exception 'This audit has not been submitted yet.'; end if;
  if v_a.passed is distinct from false then
    raise exception 'Only an audit that did not pass can be flagged for re-audit.';
  end if;
  if v_a.capa_status is not null then
    raise exception 'This audit is already flagged (re-audit status: %).', v_a.capa_status;
  end if;

  perform set_config('app.capa_write', 'on', true);
  update audits set capa_status = 'pending_reaudit' where id = p_audit_id;
  perform set_config('app.capa_write', 'off', true);
end;
$function$;

-- unflag_reaudit()
CREATE OR REPLACE FUNCTION public.unflag_reaudit(p_audit_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_a audits%rowtype;
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    raise exception 'Only Sales Excellence staff can change a re-audit flag.';
  end if;
  select * into v_a from audits where id = p_audit_id;
  if not found then raise exception 'That audit does not exist.'; end if;
  if v_role = 'qa_auditor' and v_a.auditor_id is distinct from current_app_user_id() then
    raise exception 'You can only change flags on audits you conducted.';
  end if;
  if v_a.capa_status is distinct from 'pending_reaudit' then
    raise exception 'This audit is not waiting for a re-audit.';
  end if;
  if exists (select 1 from audits where re_audit_of = p_audit_id) then
    raise exception 'A follow-up audit is already linked — release or unlink it first.';
  end if;

  perform set_config('app.capa_write', 'on', true);
  update audits set capa_status = null where id = p_audit_id;
  perform set_config('app.capa_write', 'off', true);
end;
$function$;

-- update_calibration_session()
CREATE OR REPLACE FUNCTION public.update_calibration_session(p_id uuid, p_title text, p_scheduled_at timestamp with time zone, p_participant_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  s calibration_sessions%rowtype;
  v_ids uuid[];
begin
  select * into s from calibration_sessions where id = p_id for update;
  if not found then raise exception 'That calibration session does not exist.'; end if;
  if v_role not in ('super_admin', 'qa_manager') and s.created_by is distinct from v_me then
    raise exception 'Only the person who scheduled this session, or a Deputy Manager / Super Admin, can change it.';
  end if;
  if s.status <> 'scheduled' then raise exception 'Only a scheduled session can be changed (this one is %).', s.status; end if;
  if p_scheduled_at is null then raise exception 'Choose a date and time.'; end if;
  if p_scheduled_at is distinct from s.scheduled_at and p_scheduled_at < now() - interval '5 minutes' then
    raise exception 'The date and time cannot be in the past.';
  end if;

  -- the scheduler can never be removed from their own session
  select array_agg(distinct x) into v_ids from unnest(array_append(coalesce(p_participant_ids, '{}'::uuid[]), s.created_by)) as x;
  perform calibration_check_participants(s.kind, s.team_name, s.site_name, v_ids);

  update calibration_sessions
     set title = nullif(btrim(coalesce(p_title, '')), ''), scheduled_at = p_scheduled_at
   where id = p_id;

  delete from calibration_participants where session_id = p_id and not (user_id = any (v_ids));
  insert into calibration_participants (session_id, user_id, role_at_invite, is_scheduler)
  select p_id, u.id, u.role, (u.id = s.created_by) from users u
   where u.id = any (v_ids)
     and not exists (select 1 from calibration_participants p where p.session_id = p_id and p.user_id = u.id);
end;
$function$;

-- calibration_invite_problem()
CREATE OR REPLACE FUNCTION public.calibration_invite_problem(p_user_id uuid, p_kind text, p_team text, p_site text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  u users%rowtype;
begin
  select * into u from users where id = p_user_id;
  if not found then return 'Someone invited does not exist.'; end if;
  if not u.is_active then return u.name || ' is not an active user.'; end if;
  if u.role in ('qa_auditor', 'qa_manager', 'super_admin') then return null; end if;
  if u.role = 'team_lead' then
    if p_kind <> 'team' then
      return u.name || ' is a Team Lead — a QA-only session can include Sales Excellence staff only.';
    end if;
    if u.team_name is distinct from p_team or u.site_name is distinct from p_site then
      return u.name || ' is not a Team Lead of ' || p_team || ' · ' || p_site || ' — only that exact team and site can be invited.';
    end if;
    return null;
  end if;
  return u.name || ' cannot be a calibration participant (' || u.role || ').';
end;
$function$;

-- calibration_check_participants()
CREATE OR REPLACE FUNCTION public.calibration_check_participants(p_kind text, p_team text, p_site text, p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_problem text;
  v_auditors int;
begin
  if coalesce(array_length(p_ids, 1), 0) < 2 then
    raise exception 'A calibration session needs at least two participants (you and someone else).';
  end if;
  if array_length(p_ids, 1) > 30 then
    raise exception 'A calibration session can have at most 30 participants.';
  end if;
  foreach v_id in array p_ids loop
    v_problem := calibration_invite_problem(v_id, p_kind, p_team, p_site);
    if v_problem is not null then raise exception '%', v_problem; end if;
  end loop;
  select count(*) into v_auditors from users where id = any (p_ids) and role = 'qa_auditor';
  if v_auditors < 1 then
    raise exception 'At least one Sales Coach must take part.';
  end if;
end;
$function$;

-- cancel_calibration_session()
CREATE OR REPLACE FUNCTION public.cancel_calibration_session(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  s calibration_sessions%rowtype;
begin
  select * into s from calibration_sessions where id = p_id for update;
  if not found then raise exception 'That calibration session does not exist.'; end if;
  if v_role not in ('super_admin', 'qa_manager') and s.created_by is distinct from v_me then
    raise exception 'Only the person who scheduled this session, or a Deputy Manager / Super Admin, can cancel it.';
  end if;
  if s.status <> 'scheduled' then raise exception 'Only a scheduled session can be cancelled (this one is %).', s.status; end if;
  update calibration_sessions set status = 'cancelled' where id = p_id;
end;
$function$;

-- create_calibration_session()
CREATE OR REPLACE FUNCTION public.create_calibration_session(p_kind text, p_title text, p_item_type text, p_item_reference text, p_crm_lead_id text, p_crm_call_id text, p_call_started_at timestamp with time zone, p_call_ended_at timestamp with time zone, p_call_recording_url text, p_call_status text, p_call_destination text, p_rubric_id uuid, p_team_name text, p_site_name text, p_scheduled_at timestamp with time zone, p_participant_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  v_ids uuid[];
  v_id uuid;
  v_team text := btrim(coalesce(p_team_name, ''));
  v_site text := btrim(coalesce(p_site_name, ''));
begin
  if v_role not in ('qa_auditor', 'qa_manager', 'super_admin') then
    raise exception 'Only Sales Coaches, Deputy Managers and Super Admins can schedule a calibration session.';
  end if;
  if p_kind not in ('team', 'qa_only') then raise exception 'Choose a kind of session.'; end if;
  if v_team = '' or v_site = '' then raise exception 'Choose the team/channel and the site this session is for.'; end if;
  if not exists (select 1 from rubrics where id = p_rubric_id and is_active) then
    raise exception 'Choose an active rubric.';
  end if;
  if p_scheduled_at is null then raise exception 'Choose a date and time.'; end if;
  if p_scheduled_at < now() - interval '5 minutes' then raise exception 'The date and time cannot be in the past.'; end if;

  -- the scheduler is always in; then the people they picked (de-duplicated)
  select array_agg(distinct x) into v_ids from unnest(array_append(coalesce(p_participant_ids, '{}'::uuid[]), v_me)) as x;
  perform calibration_check_participants(p_kind, v_team, v_site, v_ids);

  insert into calibration_sessions (
    kind, title, item_type, item_reference, crm_lead_id, crm_call_id, call_started_at, call_ended_at,
    call_recording_url, call_status, call_destination, rubric_id, team_name, site_name, scheduled_at, created_by
  ) values (
    p_kind, nullif(btrim(coalesce(p_title, '')), ''), p_item_type, nullif(btrim(coalesce(p_item_reference, '')), ''),
    nullif(btrim(coalesce(p_crm_lead_id, '')), ''), nullif(btrim(coalesce(p_crm_call_id, '')), ''), p_call_started_at, p_call_ended_at,
    nullif(btrim(coalesce(p_call_recording_url, '')), ''), p_call_status, p_call_destination, p_rubric_id, v_team, v_site, p_scheduled_at, v_me
  ) returning id into v_id;

  insert into calibration_participants (session_id, user_id, role_at_invite, is_scheduler)
  select v_id, u.id, u.role, (u.id = v_me) from users u where u.id = any (v_ids);

  return v_id;
end;
$function$;

-- close_calibration_session()
CREATE OR REPLACE FUNCTION public.close_calibration_session(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  s calibration_sessions%rowtype;
begin
  select * into s from calibration_sessions where id = p_id for update;
  if not found then raise exception 'That calibration session does not exist.'; end if;
  if v_role not in ('super_admin', 'qa_manager') and s.created_by is distinct from v_me then
    raise exception 'Only the person who scheduled this session, or a Deputy Manager / Super Admin, can close it.';
  end if;
  if s.status <> 'scheduled' then raise exception 'Only a scheduled session can be closed (this one is %).', s.status; end if;
  if (select count(*) from calibration_scores where session_id = p_id) < 2 then
    raise exception 'At least two participants must have submitted a score before the session can be closed.';
  end if;
  update calibration_sessions set status = 'closed' where id = p_id;
end;
$function$;

-- set_revenue_target_rule()
CREATE OR REPLACE FUNCTION public.set_revenue_target_rule(p_ojt boolean, p_label text, p_team text, p_value numeric, p_from text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_from date;
  v_stage text := case when p_ojt then 'ojt' end;
  v_label text := case when p_ojt then null else p_label end;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change revenue targets.';
  end if;
  if p_value is null or p_value < 0 then raise exception 'The target must be zero or more dollars a week.'; end if;
  perform _validate_target_key(p_ojt, v_label, p_team);
  v_from := _target_effective_week(p_from);

  update revenue_target_rules
     set weekly_revenue_target_usd = p_value, created_by = v_me, created_at = now()
   where stage is not distinct from v_stage and vintage_label is not distinct from v_label
     and team_name is not distinct from p_team and effective_from = v_from;
  if not found then
    insert into revenue_target_rules (stage, vintage_label, team_name, weekly_revenue_target_usd, effective_from, created_by)
    values (v_stage, v_label, p_team, p_value, v_from, v_me);
  end if;
  return v_from;
end;
$function$;

-- set_audit_target_rule()
CREATE OR REPLACE FUNCTION public.set_audit_target_rule(p_ojt boolean, p_label text, p_team text, p_value integer, p_from text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_from date;
  v_stage text := case when p_ojt then 'ojt' end;
  v_label text := case when p_ojt then null else p_label end;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change audit targets.';
  end if;
  if p_value is null or p_value < 0 or p_value > 100 then raise exception 'The target must be between 0 and 100 audits a week.'; end if;
  perform _validate_target_key(p_ojt, v_label, p_team);
  v_from := _target_effective_week(p_from);

  -- The same rule for the same starting week is corrected in place (it has not applied to a finished week);
  -- a different starting week appends a new version. History is never rewritten.
  update audit_target_rules
     set weekly_audit_target = p_value, created_by = v_me, created_at = now()
   where stage is not distinct from v_stage and vintage_label is not distinct from v_label
     and team_name is not distinct from p_team and effective_from = v_from;
  if not found then
    insert into audit_target_rules (stage, vintage_label, team_name, weekly_audit_target, effective_from, created_by)
    values (v_stage, v_label, p_team, p_value, v_from, v_me);
  end if;
  return v_from;
end;
$function$;

-- ojt_transition()
CREATE OR REPLACE FUNCTION public.ojt_transition(p_agent_id uuid, p_to_stage text, p_note text DEFAULT NULL::text, p_joining_date date DEFAULT NULL::date, p_retrain_start date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  u users%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_start date;
  v_end date;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change an OJT candidate''s stage.';
  end if;
  if p_to_stage not in ('re_training', 'active', 'not_certified', 'discontinued') then
    raise exception 'Choose a valid stage to move to.';
  end if;
  if p_to_stage in ('not_certified', 'discontinued') and v_note is null then
    raise exception 'A reason is required.';
  end if;

  select * into u from users where id = p_agent_id for update;
  if not found or u.role <> 'agent' then raise exception 'No such agent.'; end if;
  if u.employment_stage not in ('ojt', 're_training') then
    raise exception '% is not currently in OJT or re-training (stage: %).', u.name, u.employment_stage;
  end if;
  if p_to_stage = 're_training' and u.employment_stage <> 'ojt' then
    raise exception 'Only an OJT candidate can be moved into re-training — % is already in re-training.', u.name;
  end if;

  if p_to_stage = 'active' then
    if p_joining_date is null then raise exception 'A joining date is required to certify.'; end if;
    if p_joining_date > (now() at time zone 'Asia/Dhaka')::date then raise exception 'The joining date cannot be in the future.'; end if;
    update users set employment_stage = 'active', joining_date = p_joining_date where id = p_agent_id;
  elsif p_to_stage = 're_training' then
    v_start := coalesce(p_retrain_start, (now() at time zone 'Asia/Dhaka')::date);
    v_end := v_start + 2;
    update users set employment_stage = 're_training' where id = p_agent_id;
  else
    update users set employment_stage = p_to_stage where id = p_agent_id;
  end if;

  insert into ojt_status_history (agent_id, from_stage, to_stage, re_training_start_date, re_training_end_date, note, changed_by)
  values (p_agent_id, u.employment_stage, p_to_stage, v_start, v_end, v_note, v_me);
end;
$function$;

-- set_pip_policy()
CREATE OR REPLACE FUNCTION public.set_pip_policy(p_revenue_benchmark numeric, p_vintage_min_weeks integer, p_duration_weeks integer, p_target_revenue numeric, p_bottom_n_per_site integer, p_scoped_teams text[] DEFAULT NULL::text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_prev_scope text[];
  v_scope text[];
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change the PIP policy.';
  end if;
  select scoped_teams into v_prev_scope from pip_policies where effective_to is null;
  v_scope := coalesce(p_scoped_teams, v_prev_scope, array['Telesales']);
  if cardinality(v_scope) = 0 then raise exception 'Choose at least one team/channel for PIP to apply to.'; end if;
  if not (v_scope <@ array['Telesales', 'CX Non-Voice', 'CX Inbound', 'Engagement', 'Retention', 'TS3P']) then
    raise exception 'Unknown team/channel in the PIP scope.';
  end if;

  update pip_policies set effective_to = now() where effective_to is null;
  insert into pip_policies (revenue_benchmark, vintage_min_weeks, duration_weeks, target_revenue, bottom_n_per_site,
                            scoped_teams, created_by)
  values (p_revenue_benchmark, p_vintage_min_weeks, p_duration_weeks, p_target_revenue, p_bottom_n_per_site,
          v_scope, current_app_user_id())
  returning id into v_id;
  return v_id;
end $function$;

-- pip_decide_request()
CREATE OR REPLACE FUNCTION public.pip_decide_request(p_request_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_req pip_manager_requests%rowtype;
  v_cycle pip_cycles%rowtype;
  v_policy pip_policies%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_agent users%rowtype;
  v_w_start date;
  v_w_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_rev numeric;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can decide a Manager''s request.';
  end if;
  if p_action not in ('accept', 'reject') then raise exception 'Choose accept or reject.'; end if;
  select * into v_req from pip_manager_requests where id = p_request_id for update;
  if not found then raise exception 'That request does not exist.'; end if;
  if v_req.status <> 'pending' then raise exception 'This request was already decided.'; end if;
  select * into v_cycle from pip_cycles where id = v_req.pip_cycle_id;
  if v_cycle.published_at is not null then raise exception 'This cycle has already been published.'; end if;

  if p_action = 'accept' then
    if v_req.request_type = 'exclude' then
      update pip_candidates set status = 'excluded', exclusion_reason = v_req.reason, excluded_by = v_me
       where pip_cycle_id = v_req.pip_cycle_id and agent_id = v_req.agent_id and status = 'suggested';
      if not found then raise exception 'This person is no longer a suggested candidate — someone else already changed their status.'; end if;
    else -- include
      if exists (select 1 from pip_candidates where pip_cycle_id = v_req.pip_cycle_id and agent_id = v_req.agent_id and status in ('suggested', 'approved')) then
        raise exception 'This person is already on the list.';
      end if;

      v_w_start := (v_cycle.month - interval '1 month')::date;
      v_w_end := v_cycle.month - 1;
      v_from := (v_w_start::timestamp) at time zone 'Asia/Dhaka';
      v_to := (v_cycle.month::timestamp) at time zone 'Asia/Dhaka';
      select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0) into v_rev
        from agent_revenue_transactions t
       where t.agent_id = v_req.agent_id and t.purchase_created_at >= v_from and t.purchase_created_at < v_to;

      -- A previously-excluded row for this (cycle, agent) already exists (pip_candidates has a unique
      -- (pip_cycle_id, agent_id) key) — restore it rather than insert a duplicate.
      update pip_candidates set status = 'suggested', exclusion_reason = null, excluded_by = null,
             revenue_at_selection = round(v_rev, 2), revenue_unit_used = 'USD',
             revenue_window_start = v_w_start, revenue_window_end = v_w_end
       where pip_cycle_id = v_req.pip_cycle_id and agent_id = v_req.agent_id and status = 'excluded';
      if not found then
        select * into v_agent from users where id = v_req.agent_id;
        select * into v_policy from pip_policies where id = v_cycle.policy_id;
        insert into pip_candidates (pip_cycle_id, agent_id, team_name, site_name, vintage_weeks_at_selection, target_revenue,
                                    revenue_at_selection, revenue_unit_used, revenue_window_start, revenue_window_end, status)
        values (v_req.pip_cycle_id, v_req.agent_id, v_agent.team_name, v_agent.site_name,
                case when v_agent.joining_date is null then null else
                  (v_cycle.start_date - (
                     v_agent.joining_date + case when extract(dow from v_agent.joining_date)::int = 6 then 0
                                                 else (6 - extract(dow from v_agent.joining_date)::int + 7) % 7 end
                   )) / 7 end,
                v_policy.target_revenue,
                round(v_rev, 2), 'USD', v_w_start, v_w_end,
                'suggested');
      end if;
    end if;
  end if;

  update pip_manager_requests
     set status = case p_action when 'accept' then 'accepted' else 'rejected' end,
         decided_by = v_me, decided_at = now(), decision_note = v_note
   where id = p_request_id;
end $function$;

-- qa_manager_decide_review_revision()
CREATE OR REPLACE FUNCTION public.qa_manager_decide_review_revision(p_id uuid, p_decision text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_r review_requests%rowtype;
  v_reaudit audits%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can decide a Review Request.';
  end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Choose approve or reject.'; end if;
  select * into v_r from review_requests where id = p_id for update;
  if not found then raise exception 'That Review Request does not exist.'; end if;
  if v_r.status <> 'with_qa_manager' then raise exception 'This Review Request is not waiting on a decision.'; end if;
  if v_r.reaudit_audit_id is null then raise exception 'The re-audit has not been started yet.'; end if;
  select * into v_reaudit from audits where id = v_r.reaudit_audit_id;
  if v_reaudit.status = 'draft' then raise exception 'The re-audit has not been submitted yet.'; end if;
  if v_note = '' then raise exception 'A note is required.'; end if;
  if length(v_note) > 2000 then raise exception 'The note can be at most 2000 characters.'; end if;

  if p_decision = 'approve' then
    update audits set superseded_by = v_r.reaudit_audit_id where id = v_r.audit_id;
    update review_requests
       set status = 'resolved', final_outcome = 'revised',
           final_decided_by = current_app_user_id(), final_decided_at = now(), final_note = v_note
     where id = p_id;
  else
    update review_requests
       set status = 'resolved', final_outcome = 'no_change',
           final_decided_by = current_app_user_id(), final_decided_at = now(), final_note = v_note
     where id = p_id;
  end if;
end;
$function$;

-- pip_publish_cycle()
CREATE OR REPLACE FUNCTION public.pip_publish_cycle(p_cycle_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_cycle pip_cycles%rowtype;
  v_n int := 0;
  v_row record;
  v_prior record;
  v_consec int;
  v_lifetime int;
  v_week date;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can publish a PIP cycle.';
  end if;
  select * into v_cycle from pip_cycles where id = p_cycle_id for update;
  if not found then raise exception 'That PIP cycle does not exist.'; end if;
  if v_cycle.published_at is not null then raise exception 'This cycle was already published.'; end if;
  if not exists (select 1 from pip_candidates where pip_cycle_id = p_cycle_id) then
    raise exception 'Generate suggestions before publishing.';
  end if;

  for v_row in select id, agent_id from pip_candidates where pip_cycle_id = p_cycle_id and status = 'suggested' loop
    -- The agent's most recent PRIOR PIP (any cycle whose month is before this one's) -- excluded/
    -- suggested-only candidates never count, since the agent was never actually put on a PIP.
    select pc.status, pc.consecutive_pip_count, pc.lifetime_pip_count, c.month
      into v_prior
      from pip_candidates pc join pip_cycles c on c.id = pc.pip_cycle_id
     where pc.agent_id = v_row.agent_id and pc.status in ('approved', 'completed', 'failed')
       and c.month < v_cycle.month
     order by c.month desc limit 1;

    if not found then
      v_consec := 1; v_lifetime := 1;
    elsif v_prior.status = 'failed' and (v_prior.month + interval '1 month')::date = v_cycle.month then
      v_consec := coalesce(v_prior.consecutive_pip_count, 0) + 1;
      v_lifetime := coalesce(v_prior.lifetime_pip_count, 0) + 1;
    else
      -- A gap, OR the prior PIP was completed (passed), OR it is still unresolved -- none of these
      -- are a consecutive FAILURE, so the streak resets (see the open question in schema_045's header).
      v_consec := 1;
      v_lifetime := coalesce(v_prior.lifetime_pip_count, 0) + 1;
    end if;

    update pip_candidates
       set status = 'approved', approved_by = v_me, incentive_downgraded = true,
           consecutive_pip_count = v_consec, lifetime_pip_count = v_lifetime
     where id = v_row.id;
    v_n := v_n + 1;
  end loop;

  -- NEW: grant THIS WEEK's +1 bonus immediately, for a target row that already existed before
  -- publish (so it missed the PIP flag when its bonus was first decided). Only touches the current
  -- sales week, only a row not already frozen, only a row with no bonus applied yet -- never stacks,
  -- never re-derives Red/Zero-Seller, never touches a past or future week.
  if v_n > 0 then
    v_week := sales_week_start((now() at time zone 'Asia/Dhaka')::date);
    if v_cycle.start_date <= v_week + 6 and v_cycle.end_date >= v_week then
      update agent_weekly_audit_target t
         set bonus_applied = true,
             bonus_reasons = array['pip'],
             final_target = t.base_target + 1,
             computed_at = now()
        from pip_candidates pc
       where pc.pip_cycle_id = p_cycle_id and pc.status = 'approved'
         and t.agent_id = pc.agent_id and t.week_start = v_week
         and t.target_frozen = false and t.bonus_applied = false;
    end if;
  end if;

  -- The review window is closing: any request nobody acted on is closed out, not left pending forever.
  update pip_manager_requests set status = 'rejected', decided_by = v_me, decided_at = now(),
         decision_note = 'Cycle published without a decision on this request.'
   where pip_cycle_id = p_cycle_id and status = 'pending';

  update pip_cycles set published_at = now(), published_by = v_me where id = p_cycle_id;
  return v_n;
end $function$;

-- qa_manager_assign_review_request()
CREATE OR REPLACE FUNCTION public.qa_manager_assign_review_request(p_id uuid, p_assignee uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_r review_requests%rowtype;
  v_role text;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can assign a Review Request.';
  end if;
  select * into v_r from review_requests where id = p_id for update;
  if not found then raise exception 'That Review Request does not exist.'; end if;
  if v_r.status <> 'with_qa_manager' then raise exception 'This Review Request is not waiting on Deputy Manager.'; end if;
  if v_r.reaudit_audit_id is not null then raise exception 'The re-audit has already been started.'; end if;
  select role into v_role from users where id = p_assignee;
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    raise exception 'A Review Request can only be assigned to Sales Excellence staff.';
  end if;

  update review_requests set assigned_to = p_assignee, assigned_by = current_app_user_id(), assigned_at = now() where id = p_id;
end;
$function$;

-- start_review_reaudit()
CREATE OR REPLACE FUNCTION public.start_review_reaudit(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_r review_requests%rowtype;
  v_orig audits%rowtype;
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  v_new_id uuid;
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    raise exception 'Only Sales Excellence staff can start a re-audit.';
  end if;
  select * into v_r from review_requests where id = p_id for update;
  if not found then raise exception 'That Review Request does not exist.'; end if;
  if v_r.status <> 'with_qa_manager' then raise exception 'This Review Request is not ready for a re-audit.'; end if;
  if v_r.reaudit_audit_id is not null then raise exception 'The re-audit has already been started.'; end if;
  if v_role = 'qa_auditor' and v_r.assigned_to is distinct from v_me then
    raise exception 'This Review Request has not been assigned to you.';
  end if;

  select * into v_orig from audits where id = v_r.audit_id;

  insert into audits (
    audit_type, agent_id, auditor_id, rubric_id, item_reference,
    crm_lead_id, crm_call_id, call_started_at, call_ended_at, call_recording_url, call_status, call_destination,
    review_request_id, status
  ) values (
    v_orig.audit_type, v_orig.agent_id, v_me, v_orig.rubric_id, v_orig.item_reference,
    v_orig.crm_lead_id, v_orig.crm_call_id, v_orig.call_started_at, v_orig.call_ended_at,
    v_orig.call_recording_url, v_orig.call_status, v_orig.call_destination,
    p_id, 'draft'
  ) returning id into v_new_id;

  update review_requests set reaudit_audit_id = v_new_id, assigned_to = coalesce(assigned_to, v_me) where id = p_id;
  return v_new_id;
end;
$function$;

-- set_qa_coaching_target()
CREATE OR REPLACE FUNCTION public.set_qa_coaching_target(p_weekly_target integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the coaching target.';
  end if;
  if p_weekly_target is null or p_weekly_target <= 0 then
    raise exception 'The weekly coaching target must be a positive number.';
  end if;

  update qa_coaching_targets set effective_to = now() where effective_to is null;

  insert into qa_coaching_targets (weekly_target, effective_from, created_by)
  values (p_weekly_target, now(), current_app_user_id())
  returning id into v_id;

  return v_id;
end;
$function$;

-- admin_delete_pip_candidate()
CREATE OR REPLACE FUNCTION public.admin_delete_pip_candidate(p_candidate_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c pip_candidates%rowtype;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can remove a PIP candidate.';
  end if;
  select * into v_c from pip_candidates where id = p_candidate_id for update;
  if not found then raise exception 'That PIP candidate does not exist.'; end if;

  delete from pip_termination_flags where pip_candidate_id = p_candidate_id;
  delete from pip_trainings where pip_candidate_id = p_candidate_id;
  delete from pip_tl_feedback where pip_candidate_id = p_candidate_id;
  delete from pip_candidates where id = p_candidate_id;
end $function$;

-- campaign_report_scope()
CREATE OR REPLACE FUNCTION public.campaign_report_scope(p_manager_id uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text := current_app_role();
begin
  if v_role in ('super_admin', 'qa_manager') then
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

-- admin_delete_pip_cycle()
CREATE OR REPLACE FUNCTION public.admin_delete_pip_cycle(p_cycle_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cycle pip_cycles%rowtype;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can delete a PIP cycle.';
  end if;
  select * into v_cycle from pip_cycles where id = p_cycle_id for update;
  if not found then raise exception 'That PIP cycle does not exist.'; end if;
  if v_cycle.published_at is not null then
    raise exception 'This cycle has already been published and cannot be deleted — remove individual candidates instead, or mark them completed/failed.';
  end if;

  -- An unpublished cycle's candidates can only be 'suggested' or 'excluded' (approval only ever
  -- happens via pip_publish_cycle), so these three are defensive rather than ever actually hit —
  -- kept so this function stays correct even if that invariant ever changes.
  delete from pip_termination_flags where pip_candidate_id in (select id from pip_candidates where pip_cycle_id = p_cycle_id);
  delete from pip_trainings where pip_candidate_id in (select id from pip_candidates where pip_cycle_id = p_cycle_id);
  delete from pip_tl_feedback where pip_candidate_id in (select id from pip_candidates where pip_cycle_id = p_cycle_id);
  delete from pip_manager_requests where pip_cycle_id = p_cycle_id;
  delete from pip_candidates where pip_cycle_id = p_cycle_id;
  delete from pip_cycles where id = p_cycle_id;
end $function$;

-- pip_add_candidate()
CREATE OR REPLACE FUNCTION public.pip_add_candidate(p_cycle_id uuid, p_agent_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_cycle pip_cycles%rowtype;
  v_policy pip_policies%rowtype;
  v_agent users%rowtype;
  v_w_start date;
  v_w_end date;
  v_from timestamptz;
  v_to timestamptz;
  v_rev numeric;
  v_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can manually add a PIP candidate.';
  end if;
  select * into v_cycle from pip_cycles where id = p_cycle_id for update;
  if not found then raise exception 'That PIP cycle does not exist.'; end if;
  if v_cycle.published_at is not null then raise exception 'This cycle has already been published — the list is closed.'; end if;

  select * into v_agent from users where id = p_agent_id;
  if not found or v_agent.role <> 'agent' then raise exception 'That person is not an agent.'; end if;
  if not v_agent.is_active then raise exception 'This agent is not active.'; end if;

  if exists (select 1 from pip_candidates where pip_cycle_id = p_cycle_id and agent_id = p_agent_id and status in ('suggested', 'approved')) then
    raise exception 'This person is already on this cycle''s list.';
  end if;
  if exists (
    select 1 from pip_candidates pc join pip_cycles c on c.id = pc.pip_cycle_id
     where pc.agent_id = p_agent_id and pc.status = 'approved' and c.end_date >= v_cycle.start_date
  ) then
    raise exception 'This agent is already inside a PIP that is still running.';
  end if;

  select * into v_policy from pip_policies where id = v_cycle.policy_id;

  -- Same window/conversion generate_pip_candidates() uses (schema_041/046) — shown for context
  -- only, never used to decide whether this add is allowed (that's the whole point of a manual
  -- add, per schema_081's own header comment).
  v_w_start := (v_cycle.month - interval '1 month')::date;
  v_w_end := v_cycle.month - 1;
  v_from := (v_w_start::timestamp) at time zone 'Asia/Dhaka';
  v_to := (v_cycle.month::timestamp) at time zone 'Asia/Dhaka';
  select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0) into v_rev
    from agent_revenue_transactions t
   where t.agent_id = p_agent_id and t.purchase_created_at >= v_from and t.purchase_created_at < v_to;

  -- A previously-excluded row for this (cycle, agent) already exists (pip_candidates has a unique
  -- (pip_cycle_id, agent_id) key) — restore it rather than insert a duplicate, same as
  -- pip_decide_request()'s include-accept branch — now also recording the computed revenue rather
  -- than leaving whatever (likely null) it had from before.
  update pip_candidates set status = 'suggested', exclusion_reason = null, excluded_by = null,
         revenue_at_selection = round(v_rev, 2), revenue_unit_used = 'USD',
         revenue_window_start = v_w_start, revenue_window_end = v_w_end
   where pip_cycle_id = p_cycle_id and agent_id = p_agent_id and status = 'excluded'
   returning id into v_id;
  if v_id is not null then return v_id; end if;

  insert into pip_candidates (pip_cycle_id, agent_id, team_name, site_name, vintage_weeks_at_selection, target_revenue,
                              revenue_at_selection, revenue_unit_used, revenue_window_start, revenue_window_end, status)
  values (p_cycle_id, p_agent_id, v_agent.team_name, v_agent.site_name,
          case when v_agent.joining_date is null then null else
            (v_cycle.start_date - (
               v_agent.joining_date + case when extract(dow from v_agent.joining_date)::int = 6 then 0
                                           else (6 - extract(dow from v_agent.joining_date)::int + 7) % 7 end
             )) / 7 end,
          v_policy.target_revenue,
          round(v_rev, 2), 'USD', v_w_start, v_w_end,
          'suggested')
  returning id into v_id;
  return v_id;
end $function$;

-- record_calibration_alignment()
CREATE OR REPLACE FUNCTION public.record_calibration_alignment(p_session_id uuid, p_param_decisions jsonb, p_fatal_decisions uuid[])
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := current_app_user_id();
  v_role text := current_app_role();
  s calibration_sessions%rowtype;
  v_total numeric;
  v_earned numeric;
  v_critical boolean;
  v_score numeric;
  v_fatal_decisions uuid[] := coalesce(p_fatal_decisions, '{}'::uuid[]);
  v_missing text;
begin
  if v_me is null then raise exception 'You are not signed in.'; end if;
  select * into s from calibration_sessions where id = p_session_id for update;
  if not found then raise exception 'That calibration session does not exist.'; end if;
  if v_role not in ('super_admin', 'qa_manager') and s.created_by is distinct from v_me then
    raise exception 'Only the person who scheduled this session, or a Deputy Manager / Super Admin, can record the alignment outcome.';
  end if;
  if s.status <> 'closed' then raise exception 'Alignment can only be recorded once the session is closed.'; end if;
  if (select count(*) from calibration_scores where session_id = p_session_id) < 2 then
    raise exception 'At least two submitted scores are needed before an alignment outcome can be recorded.';
  end if;

  create temp table _align_marks on commit drop as
    select (m ->> 'parameter_id')::uuid as parameter_id, (m ->> 'passed')::boolean as passed
      from jsonb_array_elements(coalesce(p_param_decisions, '[]'::jsonb)) m;
  if exists (select 1 from _align_marks where parameter_id is null or passed is null) then
    raise exception 'Every decision needs a parameter and a Pass/Fail choice.';
  end if;
  if exists (
    select 1 from _align_marks am where not exists (
      select 1 from rubric_parameters rp join rubric_categories rc on rc.id = rp.category_id
       where rp.id = am.parameter_id and rc.rubric_id = s.rubric_id)
  ) then
    raise exception 'A decision does not match this session''s rubric.';
  end if;
  if exists (select 1 from unnest(v_fatal_decisions) x where not exists (select 1 from fatal_parameters f where f.id = x and f.rubric_id = s.rubric_id)) then
    raise exception 'A fatal decision does not match this session''s rubric.';
  end if;

  -- The final verdict per parameter: an explicit decision, else the group's unanimous value, else
  -- NULL — still split and nobody decided it. Refused below, naming the one parameter so it's
  -- directly actionable rather than a generic "incomplete" error.
  create temp table _final_params on commit drop as
    select rp.id as parameter_id, rp.points,
           coalesce(
             (select am.passed from _align_marks am where am.parameter_id = rp.id),
             case when (select count(distinct csp.passed) from calibration_score_params csp
                          join calibration_scores cs on cs.id = csp.score_id
                         where cs.session_id = p_session_id and csp.parameter_id = rp.id) = 1
                  then (select bool_and(csp.passed) from calibration_score_params csp
                          join calibration_scores cs on cs.id = csp.score_id
                         where cs.session_id = p_session_id and csp.parameter_id = rp.id)
             end
           ) as passed
      from rubric_parameters rp join rubric_categories rc on rc.id = rp.category_id
     where rc.rubric_id = s.rubric_id;

  select rp.name into v_missing
    from rubric_parameters rp join _final_params fp on fp.parameter_id = rp.id
   where fp.passed is null limit 1;
  if v_missing is not null then
    raise exception 'The group split on "%" — decide it before saving.', v_missing;
  end if;

  select coalesce(sum(points), 0) into v_total from _final_params;
  select coalesce(sum(points) filter (where passed), 0) into v_earned from _final_params;
  if v_total <= 0 then raise exception 'This rubric has no scoring parameters.'; end if;

  -- The final fatal outcome: unanimously-ticked fatals, plus whichever split ones were confirmed.
  create temp table _final_fatals on commit drop as
    select f.id as fatal_parameter_id, f.severity,
           (f.id = any (v_fatal_decisions)) or (
             exists (select 1 from calibration_scores cs where cs.session_id = p_session_id)
             and not exists (
               select 1 from calibration_scores cs
                where cs.session_id = p_session_id
                  and not exists (select 1 from calibration_score_fatals csf where csf.score_id = cs.id and csf.fatal_parameter_id = f.id)
             )
           ) as ticked
      from fatal_parameters f
     where f.rubric_id = s.rubric_id;

  select exists (select 1 from _final_fatals where ticked and severity = 'critical') into v_critical;
  v_score := case when v_critical then 0 else round(v_earned / v_total * 100, 2) end;

  insert into calibration_alignment (session_id, aligned_score_percent, aligned_critical_fail, aligned_by, aligned_at)
  values (p_session_id, v_score, v_critical, v_me, now())
  on conflict (session_id) do update
    set aligned_score_percent = excluded.aligned_score_percent,
        aligned_critical_fail = excluded.aligned_critical_fail,
        aligned_by = excluded.aligned_by,
        aligned_at = excluded.aligned_at;

  delete from calibration_alignment_params where session_id = p_session_id;
  insert into calibration_alignment_params (session_id, parameter_id, passed)
  select p_session_id, parameter_id, passed from _final_params;

  delete from calibration_alignment_fatals where session_id = p_session_id;
  insert into calibration_alignment_fatals (session_id, fatal_parameter_id)
  select p_session_id, fatal_parameter_id from _final_fatals where ticked;

  drop table _align_marks;
  drop table _final_params;
  drop table _final_fatals;
  return v_score;
end;
$function$;

-- set_qa_impact_weights()
CREATE OR REPLACE FUNCTION public.set_qa_impact_weights(p_audit numeric, p_coaching numeric, p_sales_growth numeric, p_vintage_target numeric, p_agent_recovery numeric, p_zero_seller numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_sum numeric;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the Impact Report weights.';
  end if;
  v_sum := coalesce(p_audit, 0) + coalesce(p_coaching, 0) + coalesce(p_sales_growth, 0)
         + coalesce(p_vintage_target, 0) + coalesce(p_agent_recovery, 0) + coalesce(p_zero_seller, 0);
  if abs(v_sum - 100) > 0.01 then
    raise exception 'The six weights must add up to 100 (got %).', v_sum;
  end if;

  update qa_impact_weights set effective_to = now() where effective_to is null;

  insert into qa_impact_weights (w_audit, w_coaching, w_sales_growth, w_vintage_target, w_agent_recovery, w_zero_seller, effective_from, created_by)
  values (p_audit, p_coaching, p_sales_growth, p_vintage_target, p_agent_recovery, p_zero_seller, now(), current_app_user_id())
  returning id into v_id;

  return v_id;
end;
$function$;

-- pip_decide()
CREATE OR REPLACE FUNCTION public.pip_decide(p_candidate_id uuid, p_action text, p_note text DEFAULT NULL::text, p_flag_next_pip boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c pip_candidates%rowtype;
  v_cycle pip_cycles%rowtype;
  v_actor uuid := current_app_user_id();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change a PIP candidate.';
  end if;
  select * into v_c from pip_candidates where id = p_candidate_id for update;
  if not found then raise exception 'That PIP candidate does not exist.'; end if;
  select * into v_cycle from pip_cycles where id = v_c.pip_cycle_id;

  if p_action = 'exclude' then
    if v_cycle.published_at is not null then raise exception 'This cycle has already been published.'; end if;
    if v_c.status <> 'suggested' then raise exception 'Only a suggested candidate can be excluded (this one is %).', v_c.status; end if;
    if v_note is null then raise exception 'A reason is required to exclude a candidate.'; end if;
    update pip_candidates set status = 'excluded', exclusion_reason = v_note, excluded_by = v_actor where id = p_candidate_id;
  elsif p_action = 'restore' then
    if v_cycle.published_at is not null then raise exception 'This cycle has already been published.'; end if;
    if v_c.status <> 'excluded' then raise exception 'Only an excluded candidate can be restored (this one is %).', v_c.status; end if;
    update pip_candidates set status = 'suggested', exclusion_reason = null, excluded_by = null where id = p_candidate_id;
  elsif p_action = 'complete' then
    if v_c.status <> 'approved' then raise exception 'Only an approved PIP can be completed (this one is %).', v_c.status; end if;
    update pip_candidates set status = 'completed', decision_note = v_note where id = p_candidate_id;
  elsif p_action = 'fail' then
    if v_c.status <> 'approved' then raise exception 'Only an approved PIP can be marked failed (this one is %).', v_c.status; end if;
    update pip_candidates set status = 'failed', decision_note = v_note, flagged_for_next_pip = coalesce(p_flag_next_pip, false) where id = p_candidate_id;
    if coalesce(v_c.consecutive_pip_count, 1) >= 2 then
      insert into pip_termination_flags (pip_candidate_id, agent_id, consecutive_count_at_flag)
      values (p_candidate_id, v_c.agent_id, v_c.consecutive_pip_count);
    end if;
  else
    raise exception 'Unknown action "%" (use exclude, restore, complete or fail — approval is now done by publishing the whole cycle).', p_action;
  end if;
  return (select status from pip_candidates where id = p_candidate_id);
end $function$;

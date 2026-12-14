-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager coaching & re-audit
-- queues (2026-12-13), closing the two UI gaps schema_126 itself
-- flagged as "STILL TO BUILD": a screen to log Zero-Seller/PIP
-- coaching sessions, and a screen to assign + review calibration
-- re-audits. Jamil's own instruction: "Deputy manager can get similar
-- audit priority suggestion and coaching schedule option as like sales
-- coach... he should get a list of agents in his portal," confirmed to
-- include re-audit assignment in this same round.
--
-- Three real bugs fixed here, found while tracing how a
-- 'dm_calibration_reaudit' submission flows through the rest of the
-- system (schema_126's own comment said this was needed, not done
-- yet):
--   1. write_audit_results()'s automatic CAPA repeat-mistake tracking
--      (Part 2a) had NO check_mode guard at all -- a completed
--      calibration re-audit would have fed the real agent/parameter
--      repeat-mistake cache a SECOND time for the same underlying
--      call, double-counting. Guarded to 'audit' only.
--   2. flag_reaudit() (manual CAPA flag, schema_028) had no check_mode
--      guard either -- a low-scoring calibration re-audit could be
--      flagged as if it were a real failing audit needing its own
--      follow-up re-audit, which makes no sense for a re-audit of a
--      re-audit. Guarded to 'audit' only.
--   3. file_review_request() (schema_078) only excluded
--      check_mode = 'sample_check', exactly the gap schema_126's own
--      preamble named ("mirror schema_078's guard with an added OR for
--      this new value") but never applied. Added.
-- Apply after schema_135.
-- ============================================================

-- ---- 1. write_audit_results(): CAPA repeat-mistake tracking only for a
--         real audit, never a calibration re-audit (same signature, no drop needed).
create or replace function write_audit_results(p_audit_id uuid, p_actor uuid, p_finalize boolean, p_results jsonb, p_ticks jsonb, p_fatals jsonb, p_overall_feedback text default null, p_campaigns jsonb default null)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  c_overall_max constant int := 2000;
  c_param_max constant int := 500;
  c_fatal_max constant int := 1000;
  c_language_max constant int := 300;
  v_audit audits%rowtype;
  v_n int;
  v_expected int;
  v_params int;
  v_max numeric;
  v_total numeric;
  v_earned numeric;
  v_crit boolean;
  v_score numeric;
  v_green numeric;
  v_yellow numeric;
  v_passed boolean;
  v_overall text;
  v_fatals jsonb;
  v_team text;
  v_prev_campaigns uuid[];
  v_prev_answers jsonb;
  v_seen_campaigns uuid[];
  v_seen_checks uuid[];
  v_entry jsonb;
  v_ans jsonb;
  v_cid uuid;
  v_tid uuid;
  v_vid uuid;
  v_camp campaigns%rowtype;
  v_type campaign_check_types%rowtype;
  v_val campaign_check_values%rowtype;
  v_param_id uuid;
  v_this_passed boolean;
  v_fail_window int;
begin
  select * into v_audit from audits where id = p_audit_id for update;
  if not found then
    raise exception 'Audit not found.';
  end if;
  if v_audit.auditor_id is distinct from p_actor then
    raise exception 'Only the auditor who started this audit can score it.';
  end if;
  if v_audit.status <> 'draft' then
    raise exception 'This audit has already been submitted and can no longer be changed.';
  end if;

  select coalesce(jsonb_agg(
           case when jsonb_typeof(f) = 'string'
                then jsonb_build_object('fatal_parameter_id', f #>> '{}', 'feedback', null::text)
                else f end), '[]'::jsonb)
    into v_fatals
  from jsonb_array_elements(coalesce(p_fatals, '[]'::jsonb)) f;

  if exists (
    select 1 from jsonb_array_elements(v_fatals) f
    where jsonb_typeof(f) <> 'object' or (f ->> 'fatal_parameter_id') is null
  ) then
    raise exception 'A fatal error entry is malformed.';
  end if;

  v_overall := nullif(btrim(p_overall_feedback, E' \t\r\n'), '');
  if char_length(v_overall) > c_overall_max then
    raise exception 'Overall feedback is too long (% characters — the limit is %).', char_length(v_overall), c_overall_max;
  end if;

  if exists (
    select 1 from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
    where char_length(nullif(btrim(r ->> 'feedback', E' \t\r\n'), '')) > c_param_max
  ) then
    raise exception 'Feedback on a parameter is too long (the limit is % characters).', c_param_max;
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_fatals) f
    where char_length(nullif(btrim(f ->> 'feedback', E' \t\r\n'), '')) > c_fatal_max
  ) then
    raise exception 'Feedback on a fatal error is too long (the limit is % characters).', c_fatal_max;
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_fatals) f
    where char_length(nullif(btrim(f ->> 'language_used', E' \t\r\n'), '')) > c_language_max
  ) then
    raise exception 'The language used on a fatal error is too long (the limit is % characters).', c_language_max;
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_fatals) f
    where (f ->> 'incident_start_seconds') is not null
      and (
        (f ->> 'incident_start_seconds')::int < 0
        or (
          (f ->> 'incident_end_seconds') is not null
          and (f ->> 'incident_end_seconds')::int <= (f ->> 'incident_start_seconds')::int
        )
      )
  ) then
    raise exception 'A fatal error''s incident end time must be after its start time.';
  end if;

  if exists (
    select 1 from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
    where (r ->> 'passed')::boolean
      and nullif(btrim(r ->> 'feedback', E' \t\r\n'), '') is not null
  ) then
    raise exception 'A parameter marked Pass cannot have feedback — feedback is only for failed parameters.';
  end if;

  delete from audit_parameter_results where audit_id = p_audit_id;
  delete from audit_fatal_results where audit_id = p_audit_id;

  update audits set overall_feedback = v_overall where id = p_audit_id;

  insert into audit_parameter_results (audit_id, parameter_id, passed, points_awarded, feedback)
  select p_audit_id, rp.id, (r ->> 'passed')::boolean,
         case when (r ->> 'passed')::boolean then rp.points else 0 end,
         case when (r ->> 'passed')::boolean then null
              else nullif(btrim(r ->> 'feedback', E' \t\r\n'), '') end
  from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
  join rubric_parameters rp on rp.id = (r ->> 'parameter_id')::uuid
  join rubric_categories rc on rc.id = rp.category_id and rc.rubric_id = v_audit.rubric_id;
  get diagnostics v_n = row_count;
  if v_n <> jsonb_array_length(coalesce(p_results, '[]'::jsonb)) then
    raise exception 'A scored parameter does not belong to this audit''s rubric (or was sent twice).';
  end if;

  insert into audit_error_ticks (audit_parameter_result_id, error_attribute_id, root_cause_category)
  select apr.id, ea.id, nullif(t ->> 'root_cause_category', '')
  from jsonb_array_elements(coalesce(p_ticks, '[]'::jsonb)) t
  join audit_parameter_results apr
    on apr.audit_id = p_audit_id and apr.parameter_id = (t ->> 'parameter_id')::uuid
  join rubric_error_attributes ea
    on ea.id = (t ->> 'error_attribute_id')::uuid and ea.parameter_id = apr.parameter_id;
  get diagnostics v_n = row_count;
  if v_n <> jsonb_array_length(coalesce(p_ticks, '[]'::jsonb)) then
    raise exception 'An error attribute was ticked under a parameter it does not belong to (or was sent twice).';
  end if;

  if exists (
    select 1 from audit_parameter_results apr
    where apr.audit_id = p_audit_id and apr.passed
      and exists (select 1 from audit_error_ticks et where et.audit_parameter_result_id = apr.id)
  ) then
    raise exception 'A parameter marked Pass cannot have error attributes ticked.';
  end if;

  select count(distinct f ->> 'fatal_parameter_id') into v_expected from jsonb_array_elements(v_fatals) f;
  if v_expected <> jsonb_array_length(v_fatals) then
    raise exception 'A fatal error was sent twice.';
  end if;
  insert into audit_fatal_results (audit_id, fatal_parameter_id, severity, feedback, incident_start_seconds, incident_end_seconds, language_used)
  select p_audit_id, fp.id, fp.severity,
         nullif(btrim(f ->> 'feedback', E' \t\r\n'), ''),
         (f ->> 'incident_start_seconds')::int,
         (f ->> 'incident_end_seconds')::int,
         nullif(btrim(f ->> 'language_used', E' \t\r\n'), '')
  from jsonb_array_elements(v_fatals) f
  join fatal_parameters fp
    on fp.id = (f ->> 'fatal_parameter_id')::uuid and fp.rubric_id = v_audit.rubric_id;
  get diagnostics v_n = row_count;
  if v_n <> v_expected then
    raise exception 'A fatal error does not belong to this audit''s rubric.';
  end if;

  if p_campaigns is not null then
    if jsonb_typeof(p_campaigns) <> 'array' then
      raise exception 'The Special Check data is malformed.';
    end if;

    select coalesce(array_agg(campaign_id), '{}'::uuid[]) into v_prev_campaigns
      from audit_campaigns where audit_id = p_audit_id;
    select coalesce(jsonb_object_agg(check_type_id::text, value_id::text), '{}'::jsonb) into v_prev_answers
      from audit_campaign_answers where audit_id = p_audit_id;
    select team_name into v_team from users where id = v_audit.agent_id;

    delete from audit_campaigns where audit_id = p_audit_id;
    v_seen_campaigns := '{}'::uuid[];

    for v_entry in select e from jsonb_array_elements(p_campaigns) e loop
      if jsonb_typeof(v_entry) <> 'object' or (v_entry ->> 'campaign_id') is null then
        raise exception 'A Special Check entry is malformed.';
      end if;
      v_cid := (v_entry ->> 'campaign_id')::uuid;

      select * into v_camp from campaigns where id = v_cid;
      if not found then
        raise exception 'A Special Check campaign no longer exists.';
      end if;
      if v_cid = any (v_seen_campaigns) then
        raise exception 'The campaign "%" was attached twice.', v_camp.name;
      end if;
      v_seen_campaigns := v_seen_campaigns || v_cid;

      if not (v_cid = any (v_prev_campaigns)) then
        if v_camp.is_archived then
          raise exception 'The campaign "%" is archived and can''t be attached to an audit.', v_camp.name;
        end if;
        if not (v_camp.all_teams or (v_team is not null and v_team = any (v_camp.team_names))) then
          raise exception 'The campaign "%" doesn''t apply to this agent''s team.', v_camp.name;
        end if;
        if not campaign_is_ready(v_cid) then
          raise exception 'The campaign "%" isn''t ready to use yet — it needs at least one check, each with at least 2 active options.', v_camp.name;
        end if;
      end if;

      insert into audit_campaigns (audit_id, campaign_id) values (p_audit_id, v_cid);

      v_seen_checks := '{}'::uuid[];
      for v_ans in select a from jsonb_array_elements(coalesce(v_entry -> 'answers', '[]'::jsonb)) a loop
        if jsonb_typeof(v_ans) <> 'object' or (v_ans ->> 'check_type_id') is null or (v_ans ->> 'value_id') is null then
          raise exception 'A Special Check answer is malformed.';
        end if;
        v_tid := (v_ans ->> 'check_type_id')::uuid;
        v_vid := (v_ans ->> 'value_id')::uuid;

        select * into v_type from campaign_check_types where id = v_tid and campaign_id = v_cid;
        if not found then
          raise exception 'An answer is for a check that isn''t part of the campaign "%".', v_camp.name;
        end if;
        select * into v_val from campaign_check_values where id = v_vid and check_type_id = v_tid;
        if not found then
          raise exception 'An answer uses an option that isn''t one of the choices for "%".', v_type.name;
        end if;
        if v_tid = any (v_seen_checks) then
          raise exception 'The check "%" was answered twice.', v_type.name;
        end if;
        v_seen_checks := v_seen_checks || v_tid;

        if (v_prev_answers ->> v_tid::text) is distinct from v_vid::text then
          if v_type.is_archived then
            raise exception 'The check "%" is archived and can no longer be answered.', v_type.name;
          end if;
          if v_val.is_archived then
            raise exception 'The option "%" is archived and can no longer be chosen.', v_val.label;
          end if;
        end if;

        insert into audit_campaign_answers (audit_id, campaign_id, check_type_id, value_id)
        values (p_audit_id, v_cid, v_tid, v_vid);
      end loop;
    end loop;
  end if;

  if not p_finalize then
    return jsonb_build_object('saved', true);
  end if;

  select coalesce(sum(rp.points), 0), count(*) into v_max, v_params
  from rubric_parameters rp
  join rubric_categories rc on rc.id = rp.category_id
  where rc.rubric_id = v_audit.rubric_id;

  select total_points into v_total from rubrics where id = v_audit.rubric_id;
  if v_max <> v_total or v_max <= 0 then
    raise exception 'This rubric''s parameter points add up to % but its total is % — fix it in Rubric Admin before submitting audits.', v_max, v_total;
  end if;

  select count(*) into v_n from audit_parameter_results where audit_id = p_audit_id;
  if v_n <> v_params then
    raise exception 'Not every parameter has been scored (% of %).', v_n, v_params;
  end if;

  if exists (
    select 1 from audit_parameter_results apr
    where apr.audit_id = p_audit_id and not apr.passed
      and not exists (select 1 from audit_error_ticks et where et.audit_parameter_result_id = apr.id)
  ) then
    raise exception 'Every failed parameter needs at least one error attribute ticked.';
  end if;

  if exists (
    select 1 from audit_error_ticks et
    join audit_parameter_results apr on apr.id = et.audit_parameter_result_id
    where apr.audit_id = p_audit_id and et.root_cause_category is null
  ) then
    raise exception 'Every ticked error attribute needs a root-cause category.';
  end if;

  select count(*) into v_n from audit_parameter_results where audit_id = p_audit_id and not passed and feedback is null;
  if v_n > 0 then
    raise exception 'Every failed parameter needs feedback for the agent (% still missing).', v_n;
  end if;

  select count(*) into v_n from audit_fatal_results where audit_id = p_audit_id and feedback is null;
  if v_n > 0 then
    raise exception 'Every fatal error you tick needs feedback (% still missing).', v_n;
  end if;

  select count(*) into v_n from audit_fatal_results where audit_id = p_audit_id and language_used is null;
  if v_n > 0 then
    raise exception 'Every fatal error you tick needs the exact language used written down (% still missing).', v_n;
  end if;

  if v_audit.call_recording_url is not null then
    select count(*) into v_n from audit_fatal_results
    where audit_id = p_audit_id and (incident_start_seconds is null or incident_end_seconds is null);
    if v_n > 0 then
      raise exception 'Every fatal error you tick needs its incident time marked on the recording (% still missing).', v_n;
    end if;
  end if;

  if exists (select 1 from audit_campaigns where audit_id = p_audit_id) then
    select count(*) into v_n
    from audit_campaigns ac
    join campaign_check_types t on t.campaign_id = ac.campaign_id and not t.is_archived
    where ac.audit_id = p_audit_id
      and not exists (select 1 from audit_campaign_answers a where a.audit_id = ac.audit_id and a.check_type_id = t.id);
    if v_n > 0 then
      raise exception 'Every check in an attached Special Check campaign needs an answer (% still missing).', v_n;
    end if;

    if v_overall is null then
      raise exception 'Overall feedback is required when a Special Check campaign is attached — it gives the agent the context for the check.';
    end if;
  end if;

  select coalesce(sum(points_awarded), 0) into v_earned from audit_parameter_results where audit_id = p_audit_id;
  select exists (select 1 from audit_fatal_results where audit_id = p_audit_id and severity = 'critical') into v_crit;
  v_score := case when v_crit then 0 else round(v_earned / v_max * 100, 2) end;

  select t.green_min, t.yellow_min into v_green, v_yellow
  from status_thresholds t
  where t.effective_to is null and t.effective_from <= now() and t.rubric_id = v_audit.rubric_id;
  if not found then
    select t.green_min, t.yellow_min into v_green, v_yellow
    from status_thresholds t
    where t.effective_to is null and t.effective_from <= now() and t.rubric_id is null;
  end if;
  if v_yellow is null then
    raise exception 'No pass mark is configured (status_thresholds), so this audit cannot be submitted.';
  end if;

  v_passed := (not v_crit) and v_score >= v_yellow;

  update audits
     set score_percent = v_score,
         passed = v_passed,
         critical_fail = v_crit,
         pass_mark_used = v_yellow,
         status = 'submitted',
         submitted_at = now()
   where id = p_audit_id;

  -- ── Automatic CAPA repeat-mistake tracking (Part 2a) ──────
  -- FIXED (schema_136): only for a real audit. A 'dm_calibration_reaudit'
  -- (schema_126) is the Deputy Manager's own hidden re-score of an
  -- already-scored call, checking the Sales Coach's accuracy -- not a
  -- fresh, independent observation of the agent. Feeding it into the same
  -- agent/parameter repeat-mistake cache would double-count the
  -- underlying call's own failure against the agent a second time.
  if v_audit.check_mode = 'audit' then
    for v_param_id, v_this_passed in
      select parameter_id, passed from audit_parameter_results where audit_id = p_audit_id
    loop
      if exists (
        select 1 from capa_repeat_mistakes where agent_id = v_audit.agent_id and parameter_id = v_param_id
      ) then
        update capa_repeat_mistakes
           set fail_count = fail_count + (case when v_this_passed then 0 else 1 end),
               status = case when v_this_passed then 'improved' else 'still_failing' end,
               last_checked_audit_id = p_audit_id,
               last_checked_at = now(),
               updated_at = now()
         where agent_id = v_audit.agent_id and parameter_id = v_param_id;
      else
        select count(*) into v_fail_window
        from (
          select apr.passed
          from audits a
          join audit_parameter_results apr on apr.audit_id = a.id and apr.parameter_id = v_param_id
          where a.agent_id = v_audit.agent_id and a.rubric_id = v_audit.rubric_id and a.status = 'submitted'
          order by a.submitted_at desc
          limit 5
        ) recent
        where not recent.passed;

        if v_fail_window >= 3 then
          insert into capa_repeat_mistakes (agent_id, parameter_id, fail_count, status, first_flagged_audit_id)
          values (v_audit.agent_id, v_param_id, v_fail_window, 'not_yet_rechecked', p_audit_id);
        end if;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'saved', true,
    'score_percent', v_score,
    'passed', v_passed,
    'critical_fail', v_crit,
    'pass_mark', v_yellow,
    'points_earned', v_earned,
    'points_possible', v_max
  );
end;
$function$;

-- ---- 2. flag_reaudit(): a calibration re-audit can't itself be flagged
--         for a follow-up re-audit -- it already IS a re-audit.
create or replace function flag_reaudit(p_audit_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  if v_a.check_mode <> 'audit' then
    raise exception 'Only a real audit can be flagged for re-audit — a Sample Check or calibration re-audit has no score to re-check.';
  end if;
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

-- ---- 3. file_review_request(): widen the existing sample_check guard
--         (schema_078) to also exclude a calibration re-audit, exactly
--         as schema_126's own preamble said this file should do.
-- Body below is the LIVE deployed function (read fresh via
-- pg_get_functiondef before writing this file, not reconstructed from
-- memory or from CLAUDE.md's prose — §14's own lesson about never
-- trusting a doc's description of a function over its real deployed
-- body) with exactly one added line: the new check_mode guard.
create or replace function file_review_request(p_audit_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_audit audits%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_filer_role text;
  v_status text;
  v_id uuid;
begin
  if v_me is null then raise exception 'You are not signed in.'; end if;
  select * into v_audit from audits where id = p_audit_id;
  if not found then raise exception 'That audit does not exist.'; end if;
  if v_audit.status = 'draft' then raise exception 'This audit has not been submitted yet.'; end if;
  if v_audit.check_mode = 'sample_check' then raise exception 'A Sample Check has no score, so it cannot have a Review Request.'; end if;
  if v_audit.check_mode = 'dm_calibration_reaudit' then raise exception 'A calibration re-audit has no score of its own and cannot have a Review Request.'; end if;
  if v_audit.review_request_id is not null then raise exception 'This audit is itself a re-audit and cannot have its own Review Request.'; end if;
  if exists (select 1 from review_requests where audit_id = p_audit_id) then
    raise exception 'A Review Request has already been filed for this audit.';
  end if;
  if v_audit.submitted_at is null or now() > v_audit.submitted_at + interval '7 days' then
    raise exception 'The 7-day window to file a Review Request on this audit has passed.';
  end if;
  if v_reason = '' then raise exception 'Explain what you are requesting a review of.'; end if;
  if length(v_reason) > 2000 then raise exception 'The reason can be at most 2000 characters.'; end if;

  if v_role = 'agent' then
    if v_audit.agent_id <> v_me then raise exception 'You can only request a review of your own audits.'; end if;
    v_filer_role := 'agent'; v_status := 'with_team_lead';
  elsif v_role = 'team_lead' then
    if v_audit.agent_id not in (select a from team_agent_ids() as a) then
      raise exception 'You can only request a review for an agent on your own team.';
    end if;
    v_filer_role := 'team_lead'; v_status := 'with_qa_manager';
  elsif v_role = 'manager' then
    if v_audit.agent_id not in (select a from manager_chain_ids() as a) then
      raise exception 'You can only request a review for an agent in your own reporting chain.';
    end if;
    v_filer_role := 'manager'; v_status := 'with_qa_manager';
  else
    raise exception 'Only the agent, or their Team Lead or Manager on their behalf, can file a Review Request.';
  end if;

  insert into review_requests (audit_id, agent_id, raised_by, filer_role, reason, status)
  values (p_audit_id, v_audit.agent_id, v_me, v_filer_role, v_reason, v_status)
  returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function file_review_request(uuid, text) from public;
grant execute on function file_review_request(uuid, text) to authenticated;

-- ---- 4. Coaching candidates — the Deputy Manager's own "who needs a
--         session" list: active Zero-Sellers and approved PIP agents,
--         scoped to his owned team(s) (dm_owned_teams, schema_126).
create or replace function dm_coaching_candidates(p_dm_id uuid)
returns table (
  agent_id uuid, agent_name text, team_name text, site_name text,
  coaching_type text, context text,
  last_session_at timestamptz, last_session_status text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_teams text[] := dm_owned_teams(p_dm_id);
begin
  if v_role not in ('super_admin', 'qa_manager') then return; end if;
  if array_length(v_teams, 1) is null then return; end if;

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
     and u.role = 'agent' and u.is_active and u.team_name = any (v_teams)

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
     and u.role = 'agent' and u.is_active and u.team_name = any (v_teams)

  order by 5, 2;
end;
$function$;
revoke all on function dm_coaching_candidates(uuid) from public;
grant execute on function dm_coaching_candidates(uuid) to authenticated;

-- ---- 5. Re-audit candidates — recent real submitted audits on his
--         owned team(s), not already assigned for a calibration re-audit.
create or replace function dm_reaudit_candidates(p_dm_id uuid, p_limit int default 50)
returns table (
  audit_id uuid, agent_id uuid, agent_name text, sales_coach_id uuid, sales_coach_name text,
  score_percent numeric, submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_teams text[] := dm_owned_teams(p_dm_id);
begin
  if v_role not in ('super_admin', 'qa_manager') then return; end if;
  if array_length(v_teams, 1) is null then return; end if;

  return query
  select a.id, u.id, u.name, sc.id, sc.name, a.score_percent, a.submitted_at
    from audits a
    join users u on u.id = a.agent_id
    join users sc on sc.id = a.auditor_id
   where a.check_mode = 'audit' and a.status = 'submitted'
     and u.team_name = any (v_teams)
     and not exists (select 1 from dm_reaudit_assignments ra where ra.original_audit_id = a.id)
   order by a.submitted_at desc
   limit p_limit;
end;
$function$;
revoke all on function dm_reaudit_candidates(uuid, int) from public;
grant execute on function dm_reaudit_candidates(uuid, int) to authenticated;

-- ---- 6. Re-audit queue — assignments this Deputy Manager has made,
--         with quality/deviation once the re-audit itself is completed
--         (populated only by dm_reaudit_completed()'s trigger, schema_126 —
--         never early, matching that file's own "never leak before
--         completed_at is set" rule).
create or replace function dm_reaudit_queue(p_dm_id uuid)
returns table (
  assignment_id uuid, original_audit_id uuid, reaudit_audit_id uuid,
  agent_id uuid, agent_name text, sales_coach_id uuid, sales_coach_name text,
  original_score numeric, assigned_at timestamptz,
  reaudit_status text, deviation_points numeric, quality_pct numeric, completed_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
begin
  if v_role not in ('super_admin', 'qa_manager') then return; end if;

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
revoke all on function dm_reaudit_queue(uuid) from public;
grant execute on function dm_reaudit_queue(uuid) to authenticated;

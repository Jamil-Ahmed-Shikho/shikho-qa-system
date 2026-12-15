-- ============================================================
-- SHIKHO QA AUDIT MANAGEMENT SYSTEM
-- Schema 131 — pip_publish_cycle() now re-checks each candidate is still
-- active before approving them (Jamil, 2026-12-15).
--
-- generate_pip_candidates() already filters to active, employment_stage =
-- 'active' agents AT GENERATION TIME — that part was always correct. The
-- real gap: nothing re-checked by the time a cycle is actually PUBLISHED
-- (suggested -> approved), days or weeks later. Confirmed live: the cycle
-- published today (2026-12-15) approved 2 Jashore Telesales agents who had
-- already been discontinued by then (Kakoli Akter Riya, Mst. Israt Jahan
-- Mim) -- and 4 more sit 'approved' on the prior cycle (published Nov 8)
-- for the same reason.
--
-- Fixed at the one place a candidate actually BECOMES a live PIP: a
-- 'suggested' row whose agent is no longer (is_active AND employment_stage
-- = 'active') at publish time is flipped to 'excluded' instead of
-- 'approved', with a system-recorded reason -- never silently dropped (same
-- "never destroy, exclude instead" principle as every other PIP removal in
-- this system), and never incentive-downgraded or counted into the
-- consecutive/lifetime streak, since they were never really put on a live
-- PIP. excluded_by is left null (no person made this call) to distinguish
-- it from a Manager's own reasoned exclusion.
--
-- Deliberately NOT addressed here, flagged not guessed: an agent who is
-- active at publish time but becomes inactive LATER, while their approved
-- PIP is still running. That is a different moment (mid-cycle, not at
-- publish) and a different decision (remove the now-stale approved row, or
-- just leave it be) -- still open, raised separately.
-- ============================================================

create or replace function pip_publish_cycle(p_cycle_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_me uuid := current_app_user_id();
  v_cycle pip_cycles%rowtype;
  v_n int := 0;
  v_excluded_inactive int := 0;
  v_row record;
  v_agent record;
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
    select is_active, employment_stage into v_agent from users where id = v_row.agent_id;

    if v_agent.is_active is not true or v_agent.employment_stage <> 'active' then
      update pip_candidates
         set status = 'excluded',
             exclusion_reason = 'Agent is no longer active (automatically excluded at publish — was suggested while active, deactivated since).'
       where id = v_row.id;
      v_excluded_inactive := v_excluded_inactive + 1;
      continue;
    end if;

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
-- Grants unchanged (create or replace preserves existing privileges) — this migration only
-- touches the function body.

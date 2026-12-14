-- ============================================================
-- SHIKHO QA SYSTEM — Impact Score Portal setters (2026-12-13)
-- Jamil: "All the parameter weightage and Payout percentage should be
-- editable" across Sales Coach, Trainer and Deputy Manager. Most of
-- the needed setter functions already exist (set_qa_impact_weights,
-- set_qa_incentive_payout_tiers, set_dm_scorecard_weights,
-- set_dm_payout_tiers, set_dm_underperformer_deduction) — the two
-- genuinely missing ones are added here, same "supersede the whole
-- row, never edit in place" pattern as every other policy table in
-- this system.
-- ============================================================

-- ---- 1. Trainer's own 3 weights (qa_trainer_weights, schema_120) had
--         no setter yet — it was seeded once and never exposed to an
--         admin screen.
create or replace function set_qa_trainer_weights(p_certification numeric, p_revenue numeric, p_discontinuation numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_sum numeric := coalesce(p_certification, 0) + coalesce(p_revenue, 0) + coalesce(p_discontinuation, 0);
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the Trainer weights.';
  end if;
  if abs(v_sum - 100) > 0.01 then
    raise exception 'The three Trainer weights must add up to 100 — they currently add up to %.', v_sum;
  end if;

  update qa_trainer_weights set effective_to = now() where effective_to is null;
  insert into qa_trainer_weights (w_certification, w_revenue, w_discontinuation, created_by)
  values (p_certification, p_revenue, p_discontinuation, current_app_user_id())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function set_qa_trainer_weights(numeric, numeric, numeric) from public;
grant execute on function set_qa_trainer_weights(numeric, numeric, numeric) to authenticated;

-- ---- 2. qa_incentive_settings (schema_120) had no setter either —
--         the 4 fields actually read live (eligibility_floor, shared by
--         Sales Coach + Trainer; trainer_revenue_share_pct; and
--         Deputy Manager's own TS3P tier rates payout_rate_l2_pct /
--         payout_rate_l3_pct, read by qa_dm_payout). The two columns
--         confirmed dead (auditor_revenue_share_pct, replaced by
--         qa_incentive_payout_tiers; underperformer_deduction_usd,
--         replaced by dm_payout_settings for Deputy Manager) are
--         carried forward unchanged rather than exposed here.
create or replace function set_qa_incentive_settings(
  p_eligibility_floor numeric, p_trainer_revenue_share_pct numeric,
  p_payout_rate_l2_pct numeric, p_payout_rate_l3_pct numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_old record;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set these incentive settings.';
  end if;
  if p_eligibility_floor is null or p_eligibility_floor < 0 or p_eligibility_floor > 100 then
    raise exception 'The eligibility floor must be a number between 0 and 100.';
  end if;
  if p_trainer_revenue_share_pct is null or p_trainer_revenue_share_pct < 0 then
    raise exception 'The Trainer revenue-share rate must be zero or more.';
  end if;
  if p_payout_rate_l2_pct is null or p_payout_rate_l3_pct is null or p_payout_rate_l2_pct < 0 or p_payout_rate_l3_pct < 0 then
    raise exception 'Both Deputy Manager TS3P tier rates must be zero or more.';
  end if;

  select * into v_old from qa_incentive_settings where effective_to is null;

  update qa_incentive_settings set effective_to = now() where effective_to is null;
  insert into qa_incentive_settings
    (eligibility_floor, auditor_revenue_share_pct, trainer_revenue_share_pct,
     payout_rate_l2_pct, payout_rate_l3_pct, underperformer_deduction_usd, created_by)
  values
    (p_eligibility_floor, coalesce(v_old.auditor_revenue_share_pct, 0.1), p_trainer_revenue_share_pct,
     p_payout_rate_l2_pct, p_payout_rate_l3_pct, coalesce(v_old.underperformer_deduction_usd, 2), current_app_user_id())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function set_qa_incentive_settings(numeric, numeric, numeric, numeric) from public;
grant execute on function set_qa_incentive_settings(numeric, numeric, numeric, numeric) to authenticated;

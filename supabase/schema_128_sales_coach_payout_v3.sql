-- ============================================================
-- SHIKHO QA SYSTEM — Sales Coach incentive v3 (2026-12-10)
-- Two corrections from Jamil's Line Manager, relayed verbatim and
-- applied directly on top of schema_120_qa_incentive_v2.sql (applied
-- live for the first time today, same session — schema_120's own
-- mechanics, weights-before-this-change and trainer blending, were
-- already confirmed by Jamil across several earlier rounds; only the
-- two pieces below are new). Deputy Manager's own feedback is a
-- separate message still to come — this file touches Sales Coach only.
--
--   1. Zero-Seller Recovery % is REMOVED from the Sales Coach's scored
--      weights (w_zero_seller: 15 -> 0) — the exact "structurally
--      near-unachievable, compute it but don't weight it" treatment
--      schema_120 itself already gave Agent Recovery% and Vintage
--      Target%. The freed 15 points go entirely to New-Joiner Growth%
--      (25 -> 40) — Jamil's own proposed figure ("New joiner target
--      achievement can be 40%"), not spread thinly across the other
--      three. New set: Audit 20 / Coaching 20 / Sales Growth 20 /
--      New-Joiner Growth 40 / Vintage Target 0 / Agent Recovery 0 /
--      Zero-Seller 0 = 100.
--      zero_seller_recovery_pct stays exactly as it is in
--      qa_auditor_ranking()'s own output — still computed, still shown
--      as a reference column — only the weight changes; no function
--      body edit needed for this half (confirmed by reading the
--      function: a weight-0 term already contributes nothing to either
--      side of the weighted average, qa_score's own CASE/SUM logic).
--      Raising it back above 0 later needs only set_qa_impact_weights()
--      again, same as Agent Recovery%/Vintage Target% already work.
--
--   2. The whole per-agent tiered-share-plus-deduction payout mechanic
--      (schema_120 part 3a/6: 0% below 75% of an agent's own target,
--      0.5% at 75-99%, 1% at 100%+, plus a flat $2/agent deduction below
--      a per-vintage absolute weekly $ threshold) is REPLACED —
--      "needs to change... make it simple": ONE flat % of the coach's
--      total coached-agent revenue for the period, where the % is
--      picked by a band of the COACH'S OWN TOTAL SCORE (not a per-agent
--      attainment check, and no deduction of any kind):
--        total_score 70-79.99 -> 0.1% of coached_revenue_usd
--        total_score 80-89.99 -> 0.2%
--        total_score 90+      -> 0.3%
--        total_score < 70 (the eligibility floor)  -> ৳0, as before
--      PLACEHOLDER RATES — Jamil's own figures, explicitly not final:
--      "the final percentage will be fix after seeing the test
--      calculation of last few weeks data." Built as a genuinely
--      editable, versioned 3-row tier set (qa_incentive_payout_tiers,
--      the same "supersede the whole set, never edit one row in place"
--      pattern as qa_underperformer_thresholds) specifically so the
--      inevitable follow-up ("make tier 2 0.25% instead") is a plain
--      admin action through set_qa_incentive_payout_tiers(), not a new
--      migration.
--      qa_underperformer_thresholds and qa_incentive_settings'
--      payout_rate_l2_pct / payout_rate_l3_pct / underperformer_deduction_usd
--      columns are left in place, UNUSED — same "kept, not dropped" call
--      schema_120 itself already made for the original flat
--      auditor_revenue_share_pct column (part 3a). Confirmed nothing in
--      the app reads any of qa_incentive_payouts/qa_incentive_settings/
--      qa_underperformer_thresholds yet (grepped src/ before writing
--      this file) — so this swap carries zero compatibility risk.
-- ============================================================

-- ---- 1. Weights: Zero-Seller Recovery -> 0, New-Joiner Growth -> 40.
update qa_impact_weights set effective_to = now() where effective_to is null;
insert into qa_impact_weights
  (w_audit, w_coaching, w_sales_growth, w_vintage_target, w_agent_recovery, w_zero_seller, w_new_joiner_growth, created_by)
values
  (20, 20, 20, 0, 0, 0, 40, null);
-- sums to 100 (20+20+20+0+0+0+40).

-- ---- 2. Payout tiers — a new, independent, versioned set keyed on the
--         Sales Coach's own total_score band. 3 rows per version; a
--         later change supersedes the whole set via
--         set_qa_incentive_payout_tiers(), never a single-row edit.
create table if not exists qa_incentive_payout_tiers (
  id uuid primary key default gen_random_uuid(),
  tier_min_score numeric not null,
  revenue_share_pct numeric not null,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

insert into qa_incentive_payout_tiers (tier_min_score, revenue_share_pct, created_by)
select v.min_score, v.pct, null
from (values (70, 0.1), (80, 0.2), (90, 0.3)) as v(min_score, pct)
where not exists (select 1 from qa_incentive_payout_tiers where effective_to is null);

create or replace function set_qa_incentive_payout_tiers(p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the incentive payout tiers.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'Provide at least one payout tier.';
  end if;

  update qa_incentive_payout_tiers set effective_to = now() where effective_to is null;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    insert into qa_incentive_payout_tiers (tier_min_score, revenue_share_pct, effective_from, created_by)
    values ((v_row->>'tier_min_score')::numeric, (v_row->>'revenue_share_pct')::numeric, now(), current_app_user_id());
  end loop;
end;
$$;
revoke all on function set_qa_incentive_payout_tiers(jsonb) from public;
grant execute on function set_qa_incentive_payout_tiers(jsonb) to authenticated;

-- ---- 3. qa_incentive_payouts() rebuilt around the tier set above. The
--         OUT column set gains payout_rate_pct (which tier actually
--         applied) — create-or-replace alone is fine here since every
--         existing column stays and only one is appended, but the old
--         function is still dropped first per this project's own
--         standing rule for any signature/shape change (§14).
drop function if exists qa_incentive_payouts(timestamptz, timestamptz, numeric);

create or replace function qa_incentive_payouts(p_from timestamptz, p_to timestamptz, p_floor numeric default null)
returns table(
  auditor_id uuid, auditor_name text, total_score numeric,
  new_joiner_growth_pct numeric, sales_growth_pct numeric, audit_pct numeric, coaching_pct numeric, zero_seller_recovery_pct numeric,
  eligible boolean, floor_used numeric,
  coached_revenue_usd numeric, payout_rate_pct numeric, payout_bdt numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_floor numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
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
  from qa_auditor_ranking(p_from, p_to, 'team') r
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

grant execute on function qa_incentive_payouts(timestamptz, timestamptz, numeric) to authenticated;

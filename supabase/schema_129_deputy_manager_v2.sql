-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager v2 (2026-12-10)
-- Jamil's fresh instruction, same session as Sales Coach's own two
-- corrections (schema_128): the Deputy Manager scorecard moves from
-- ONE blended score + ONE revenue payout to TWO separate payment
-- streams, and TS3P Target Achievement is dropped out of scoring
-- entirely. Applied directly on top of schema_126 (applied live for
-- the first time in this same session — its own mechanics, the four
-- original parameters and the TS3P revenue-share payout, were already
-- confirmed by Jamil on 2026-12-05; only what's below is new).
--
-- Verbatim instruction:
--   "TS3P need to exclude from the 4 KPI parameter where we gave him
--   40% weightage. there will be two type of payment for Deputy
--   manager. TS3P revenue wise payment as it is but it will no longer
--   depend on the eligibility score. separately we have earlier four
--   parameter from which TS3P Target Achievement we are removing.
--   keep the rest 3 where re-audit target can be 20% and PIP & Zero
--   seller 40% each. Need to check the revise score and need a pay
--   out model similar to sales coach but here the coached agents from
--   zero seller, PIP agents only."
--
-- Two payment streams, now explicit:
--   1. TS3P REVENUE PAYMENT — qa_dm_payout() (schema_126), UNCHANGED,
--      not touched by this file. Per-TS3P-agent tiered share of their
--      own revenue attainment + the $3/agent underperformer
--      deduction — exactly as already built. It never read
--      eligibility/total_score to begin with (confirmed by rereading
--      the function before writing this file), so "no longer depend
--      on the eligibility score" needed no code change here — just
--      confirms the existing design is correct and stays that way.
--   2. COACHING PAYOUT (new, qa_dm_coaching_payout() below) — modelled
--      on the Sales Coach's own score-tiered flat % of coached revenue
--      (schema_128), NOT on TS3P's book at all: "coached agents" here
--      means only agents the Deputy Manager logged a COMPLETED
--      Zero-Seller or PIP coaching session with that month
--      (dm_coaching_sessions, schema_126) — company-wide, same scope
--      dm_coaching_component() already uses for scoring those two
--      parameters, not limited to TS3P. This DOES depend on the
--      (revised) eligibility score, by the same logic the Sales Coach
--      payout already uses: the score decides which tier rate
--      applies, and nothing below the floor pays at all.
--      Kept as the Deputy Manager's OWN tier table
--      (dm_payout_tiers), not a shared one with Sales Coach's
--      qa_incentive_payout_tiers — same "independent dials" reasoning
--      schema_126 already used for the $3 vs $2 underperformer
--      deduction. Seeded with the SAME starting numbers Jamil gave
--      Sales Coach (70->0.1%, 80->0.2%, 90->0.3%) since "similar to
--      sales coach" is the explicit brief — editable separately
--      later, exactly like Sales Coach's own tiers.
--      A CLAUDE-MADE CALL, flag if wrong: this payout is denominated
--      in USD, matching qa_dm_payout()'s existing USD figures (the
--      OTHER Deputy Manager payment stream) rather than BDT like the
--      Sales Coach's own payout — so a Deputy Manager's two numbers
--      stay in one currency and are directly addable, at the cost of
--      not matching Sales Coach's BDT figure at a glance.
--
-- Weight change: TS3P Target Achievement's old 40% is REMOVED from
-- scoring (set to 0, not deleted — dm_ts3p_target_achievement() stays
-- computed and returned by qa_dm_eligibility_score() as a reference
-- column, same "never destroy, just stop weighting" treatment this
-- whole codebase already gives every retired metric, e.g. Sales
-- Coach's Zero-Seller Recovery just this same session). The freed 40
-- points split exactly as instructed: Re-Audit Completion 20,
-- PIP Coaching 40, Zero-Seller Coaching 40. 0+20+40+40=100.
-- Eligibility floor (70) and the coaching session/recovery 50/50
-- blend are untouched — not mentioned as changing.
-- ============================================================

-- ---- 1. Weights: TS3P Target Achievement -> 0; Re-Audit 20 / PIP 40 / Zero-Seller 40.
do $$
declare
  v_floor numeric; v_session_w numeric; v_recovery_w numeric; v_quota int;
begin
  select eligibility_floor, coaching_session_weight, coaching_recovery_weight, reaudit_quota_per_coach_weekly
    into v_floor, v_session_w, v_recovery_w, v_quota
    from dm_scorecard_weights where effective_to is null;

  update dm_scorecard_weights set effective_to = now() where effective_to is null;

  insert into dm_scorecard_weights
    (w_ts3p_target, w_zero_seller_coaching, w_pip_coaching, w_reaudit_completion, eligibility_floor,
     coaching_session_weight, coaching_recovery_weight, reaudit_quota_per_coach_weekly, created_by)
  values
    (0, 40, 40, 20, v_floor, v_session_w, v_recovery_w, v_quota, null);
  -- sums to 100 (0+40+40+20).
end;
$$;

-- ---- 2. Coaching-payout tiers — the Deputy Manager's own versioned
--         set, same shape as qa_incentive_payout_tiers but kept
--         separate per the "independent dials" call above.
create table if not exists dm_payout_tiers (
  id uuid primary key default gen_random_uuid(),
  tier_min_score numeric not null,
  revenue_share_pct numeric not null,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

insert into dm_payout_tiers (tier_min_score, revenue_share_pct, created_by)
select v.min_score, v.pct, null
from (values (70, 0.1), (80, 0.2), (90, 0.3)) as v(min_score, pct)
where not exists (select 1 from dm_payout_tiers where effective_to is null);

create or replace function set_dm_payout_tiers(p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the coaching payout tiers.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'Provide at least one payout tier.';
  end if;

  update dm_payout_tiers set effective_to = now() where effective_to is null;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    insert into dm_payout_tiers (tier_min_score, revenue_share_pct, effective_from, created_by)
    values ((v_row->>'tier_min_score')::numeric, (v_row->>'revenue_share_pct')::numeric, now(), current_app_user_id());
  end loop;
end;
$$;
revoke all on function set_dm_payout_tiers(jsonb) from public;
grant execute on function set_dm_payout_tiers(jsonb) to authenticated;

-- ---- 3. The new coaching payout. "Coached agents" = distinct agents
--         with a COMPLETED Zero-Seller or PIP session this month
--         (company-wide, not TS3P-scoped — dm_coaching_sessions
--         carries no team at all, same scope dm_coaching_component()
--         already reads for scoring). Tier picked from the Deputy
--         Manager's OWN revised total_score for that month.
create or replace function qa_dm_coaching_payout(p_dm_id uuid, p_month date)
returns table(
  dm_id uuid, dm_name text, month date, total_score numeric,
  coached_agent_count integer, coached_revenue_usd numeric,
  eligible boolean, floor_used numeric, payout_rate_pct numeric, payout_usd numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_month_start timestamptz := date_trunc('month', p_month)::timestamptz;
  v_month_end timestamptz := (date_trunc('month', p_month) + interval '1 month')::timestamptz;
  v_score record;
  v_agent_count int := 0;
  v_revenue numeric := 0;
  v_rate numeric;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;

  select * into v_score from qa_dm_eligibility_score(p_dm_id, p_month);

  select count(*), coalesce(sum(agent_revenue_usd(ag.agent_id, v_month_start, v_month_end)), 0)
    into v_agent_count, v_revenue
  from (
    select distinct agent_id
    from dm_coaching_sessions
    where deputy_manager_id = p_dm_id
      and session_type in ('zero_seller', 'pip')
      and status = 'completed'
      and scheduled_at >= v_month_start and scheduled_at < v_month_end
  ) ag;

  select pt.revenue_share_pct into v_rate
    from dm_payout_tiers pt
   where pt.effective_to is null and pt.tier_min_score <= v_score.total_score
   order by pt.tier_min_score desc
   limit 1;

  return query
  select
    p_dm_id, v_score.dm_name, p_month, v_score.total_score,
    v_agent_count, round(v_revenue, 2),
    v_score.eligible, v_score.eligibility_floor,
    v_rate,
    case when v_score.eligible then round(coalesce(v_rate, 0) / 100 * v_revenue, 2) else null end;
end;
$function$;

revoke all on function qa_dm_coaching_payout(uuid, date) from public;
grant execute on function qa_dm_coaching_payout(uuid, date) to authenticated;

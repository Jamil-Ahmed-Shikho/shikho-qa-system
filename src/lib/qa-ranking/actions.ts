'use server'

import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer } from '@/lib/supabase/server'

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export async function setCoachingTargetAction(weeklyTarget: number): Promise<ActionResult> {
  const user = await getAuthUser()
  if (!user || !['super_admin', 'qa_manager'].includes(user.role)) {
    return { ok: false, error: 'Only a Super Admin or Deputy Manager can set the coaching target.' }
  }
  if (!Number.isInteger(weeklyTarget) || weeklyTarget <= 0) {
    return { ok: false, error: 'The weekly coaching target must be a positive whole number.' }
  }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_qa_coaching_target', { p_weekly_target: weeklyTarget })
  if (error) return { ok: false, error: error.message }
  revalidatePath('/reports/qa-auditor-ranking')
  return { ok: true }
}

export interface ImpactWeightsInput {
  audit: number
  coaching: number
  salesGrowth: number
  vintageTarget: number
  agentRecovery: number
  zeroSeller: number
  newJoinerGrowth: number
}

export async function setImpactWeightsAction(weights: ImpactWeightsInput): Promise<ActionResult> {
  const user = await getAuthUser()
  if (!user || !['super_admin', 'qa_manager'].includes(user.role)) {
    return { ok: false, error: 'Only a Super Admin or Deputy Manager can set the Impact Report weights.' }
  }
  const values = Object.values(weights)
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
    return { ok: false, error: 'Each weight must be a number between 0 and 100.' }
  }
  const sum = values.reduce((a, b) => a + b, 0)
  if (Math.abs(sum - 100) > 0.01) {
    return { ok: false, error: `The seven weights must add up to 100 — they currently add up to ${sum}.` }
  }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_qa_impact_weights', {
    p_audit: weights.audit, p_coaching: weights.coaching, p_sales_growth: weights.salesGrowth,
    p_vintage_target: weights.vintageTarget, p_agent_recovery: weights.agentRecovery, p_zero_seller: weights.zeroSeller,
    p_new_joiner_growth: weights.newJoinerGrowth,
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath('/reports/qa-auditor-ranking')
  revalidatePath('/reports/impact-score-portal')
  return { ok: true }
}

// ============================================================
// Impact Score Portal (schema_132) — the handful of setter actions the
// trimmed portal needs that didn't already exist. Same {ok,error}
// shape, same role gate, same revalidate-the-portal-path pattern as
// every action above.
// ============================================================
const IMPACT_PORTAL_PATH = '/reports/impact-score-portal'

async function requireDmRole(): Promise<ActionResult | null> {
  const user = await getAuthUser()
  if (!user || !['super_admin', 'qa_manager'].includes(user.role)) {
    return { ok: false, error: 'Only a Super Admin or Deputy Manager can change this.' }
  }
  return null
}

export interface PayoutTierInput { tierMinScore: number; revenueSharePct: number }

function validateTiers(tiers: PayoutTierInput[]): string | null {
  if (tiers.length === 0) return 'Provide at least one payout tier.'
  for (const t of tiers) {
    if (!Number.isFinite(t.tierMinScore) || t.tierMinScore < 0 || t.tierMinScore > 100) return 'Each tier’s minimum score must be between 0 and 100.'
    if (!Number.isFinite(t.revenueSharePct) || t.revenueSharePct < 0) return 'Each tier’s revenue-share rate must be zero or more.'
  }
  return null
}

export async function setIncentivePayoutTiersAction(tiers: PayoutTierInput[]): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  const err = validateTiers(tiers); if (err) return { ok: false, error: err }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_qa_incentive_payout_tiers', {
    p_rows: tiers.map((t) => ({ tier_min_score: t.tierMinScore, revenue_share_pct: t.revenueSharePct })),
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export async function setDmPayoutTiersAction(tiers: PayoutTierInput[]): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  const err = validateTiers(tiers); if (err) return { ok: false, error: err }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_dm_payout_tiers', {
    p_rows: tiers.map((t) => ({ tier_min_score: t.tierMinScore, revenue_share_pct: t.revenueSharePct })),
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export interface TrainerWeightsInput { certification: number; revenue: number; discontinuation: number }

export async function setTrainerWeightsAction(weights: TrainerWeightsInput): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  const values = Object.values(weights)
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) return { ok: false, error: 'Each weight must be a number between 0 and 100.' }
  const sum = values.reduce((a, b) => a + b, 0)
  if (Math.abs(sum - 100) > 0.01) return { ok: false, error: `The three Trainer weights must add up to 100 — they currently add up to ${sum}.` }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_qa_trainer_weights', {
    p_certification: weights.certification, p_revenue: weights.revenue, p_discontinuation: weights.discontinuation,
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath('/reports/qa-auditor-ranking')
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export interface IncentiveSettingsInput {
  eligibilityFloor: number
  trainerRevenueSharePct: number
  dmPayoutRateL2Pct: number
  dmPayoutRateL3Pct: number
}

export async function setIncentiveSettingsAction(s: IncentiveSettingsInput): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  if (!Number.isFinite(s.eligibilityFloor) || s.eligibilityFloor < 0 || s.eligibilityFloor > 100) {
    return { ok: false, error: 'The eligibility floor must be a number between 0 and 100.' }
  }
  if ([s.trainerRevenueSharePct, s.dmPayoutRateL2Pct, s.dmPayoutRateL3Pct].some((v) => !Number.isFinite(v) || v < 0)) {
    return { ok: false, error: 'Every rate must be zero or more.' }
  }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_qa_incentive_settings', {
    p_eligibility_floor: s.eligibilityFloor, p_trainer_revenue_share_pct: s.trainerRevenueSharePct,
    p_payout_rate_l2_pct: s.dmPayoutRateL2Pct, p_payout_rate_l3_pct: s.dmPayoutRateL3Pct,
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath('/reports/qa-auditor-ranking')
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export interface DmScorecardWeightsInput {
  ts3pTarget: number
  zeroSellerCoaching: number
  pipCoaching: number
  reauditCompletion: number
  eligibilityFloor: number
  coachingSessionWeight: number
  coachingRecoveryWeight: number
  reauditQuotaPerCoachWeekly: number
}

export async function setDmScorecardWeightsAction(w: DmScorecardWeightsInput): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  const mainWeights = [w.ts3pTarget, w.zeroSellerCoaching, w.pipCoaching, w.reauditCompletion]
  if (mainWeights.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) return { ok: false, error: 'Each weight must be a number between 0 and 100.' }
  const sum = mainWeights.reduce((a, b) => a + b, 0)
  if (Math.abs(sum - 100) > 0.01) return { ok: false, error: `The four Deputy Manager weights must add up to 100 — they currently add up to ${sum}.` }
  if (Math.abs(w.coachingSessionWeight + w.coachingRecoveryWeight - 100) > 0.01) {
    return { ok: false, error: 'The session-completion and recovery weights (within each coaching parameter) must add up to 100.' }
  }
  if (w.eligibilityFloor < 0 || w.eligibilityFloor > 100) return { ok: false, error: 'The eligibility floor must be a number between 0 and 100.' }
  if (!Number.isInteger(w.reauditQuotaPerCoachWeekly) || w.reauditQuotaPerCoachWeekly < 0) return { ok: false, error: 'The weekly re-audit quota per coach must be a whole number, zero or more.' }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_dm_scorecard_weights', {
    p_ts3p_target: w.ts3pTarget, p_zero_seller_coaching: w.zeroSellerCoaching, p_pip_coaching: w.pipCoaching,
    p_reaudit_completion: w.reauditCompletion, p_eligibility_floor: w.eligibilityFloor,
    p_coaching_session_weight: w.coachingSessionWeight, p_coaching_recovery_weight: w.coachingRecoveryWeight,
    p_reaudit_quota_per_coach_weekly: w.reauditQuotaPerCoachWeekly,
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export async function setDmUnderperformerDeductionAction(amountUsd: number): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  if (!Number.isFinite(amountUsd) || amountUsd < 0) return { ok: false, error: 'The deduction amount must be zero or more.' }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_dm_underperformer_deduction', { p_amount: amountUsd })
  if (error) return { ok: false, error: error.message }
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

export interface DmTs3pTierInput { vintageLabel: string; level: number; monthlyMinRevUsd: number; managerRatePct: number; tlRatePct: number }

export async function setDmTs3pTiersAction(tiers: DmTs3pTierInput[]): Promise<ActionResult> {
  const denied = await requireDmRole(); if (denied) return denied
  if (tiers.length === 0) return { ok: false, error: 'Provide at least one tier row.' }
  for (const t of tiers) {
    if (![1, 2, 3].includes(t.level)) return { ok: false, error: 'Each level must be 1, 2 or 3.' }
    if (!Number.isFinite(t.monthlyMinRevUsd) || t.monthlyMinRevUsd < 0) return { ok: false, error: 'Each monthly minimum revenue must be zero or more.' }
    if (!Number.isFinite(t.managerRatePct) || t.managerRatePct < 0) return { ok: false, error: 'Each Manager rate must be zero or more.' }
    if (!Number.isFinite(t.tlRatePct) || t.tlRatePct < 0) return { ok: false, error: 'Each TL rate must be zero or more.' }
  }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_dm_ts3p_tiers', {
    p_rows: tiers.map((t) => ({
      vintageLabel: t.vintageLabel, level: t.level, monthlyMinRevUsd: t.monthlyMinRevUsd,
      managerRatePct: t.managerRatePct, tlRatePct: t.tlRatePct,
    })),
  })
  if (error) return { ok: false, error: error.message }
  revalidatePath(IMPACT_PORTAL_PATH)
  return { ok: true }
}

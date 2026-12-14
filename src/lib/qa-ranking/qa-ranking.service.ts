// ============================================================
// SHIKHO QA SYSTEM — QA Manager dashboard, Stage 1 (Auditor ranking) and
// Stage 2 (channel-wise audit progress) (§11). Server-only.
// qa_auditor_ranking() and qa_channel_progress() do their own role check —
// super_admin/qa_manager (Team View, always) or qa_auditor (My View or Team
// View, schema_052). The coaching-target table is QA-staff-only.
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'

export type QaRankingView = 'mine' | 'team'

export interface AuditorRankingRow {
  auditorId: string
  auditorName: string
  agentsAssigned: number
  auditsDone: number
  auditTarget: number
  auditPct: number | null
  coachingCompleted: number
  coachingScheduled: number
  coachingTargetTotal: number | null
  coachingPct: number | null
  salesGrowthPct: number | null
  /** The two raw figures salesGrowthPct is computed from — null exactly when the % itself is null
   *  (no agents assigned), never a misleading $0 (schema_113). */
  revenueNowUsd: number | null
  revenuePriorUsd: number | null
  /** New-Joiner Growth % (schema_120) — the same week-over-week revenue-growth calculation as
   *  salesGrowthPct, scoped only to agents currently in the 1st Month / 1-3 Months vintage slabs.
   *  Replaces vintageTargetMetPct (dropped — Jamil's own "kind of similar" call, 2026-11-26). */
  newJoinerCount: number
  newJoinerGrowthPct: number | null
  njRevenueNowUsd: number | null
  njRevenuePriorUsd: number | null
  /** Still computed and shown even at weight 0 (schema_120) — "if we want to add again should
   *  be able to return back" (Jamil). Never destroyed, same treatment pipRecoveryPct already got. */
  agentRecoveryPct: number | null
  zeroSellerRecoveryPct: number | null
  /** The raw cohort behind zeroSellerRecoveryPct — how many were already a zero-seller just before
   *  the period, and how many of those no longer are (schema_113). */
  zeroSellerWasCount: number | null
  zeroSellerRecoveredCount: number | null
  pipRecoveryPct: number | null
  pipConcludedThisMonth: number
  /** The QA-only score, before any Trainer blending (schema_120) — shown alongside totalScore so a
   *  dual-role auditor's blended number is never a mystery. Equal to totalScore when there was no
   *  real Trainer activity that period (hasTrainerActivity = false). */
  qaScore: number | null
  hasTrainerActivity: boolean
  trainerScore: number | null
  totalScore: number | null
}

export interface ImpactWeights {
  audit: number
  coaching: number
  salesGrowth: number
  vintageTarget: number
  agentRecovery: number
  zeroSeller: number
  newJoinerGrowth: number
}

export function isMissingQaRankingSchema(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err)
  return /qa_auditor_ranking|qa_coaching_targets|qa_channel_progress|qa_impact_weights|qa_daily_activity|qa_trainer_score|qa_trainer_cohort_raw|qa_trainer_weights|qa_trainer_ojt_revenue_target|qa_incentive_payouts?|qa_incentive_payout_tiers|qa_incentive_settings|dm_scorecard_weights|dm_payout_tiers|dm_payout_settings|qa_dm_weekly_score|qa_dm_coaching_payout|qa_dm_payout|dm_owned_teams|dm_ts3p_tiers/i.test(m) && /(does not exist|schema cache|could not find)/i.test(m)
}

function fromRow(r: {
  auditor_id: string; auditor_name: string; agents_assigned: number; audits_done: number; audit_target: number; audit_pct: number | null
  coaching_completed: number; coaching_scheduled: number; coaching_target_total: number | null; coaching_pct: number | null
  sales_growth_pct: number | null; revenue_now_usd: number | null; revenue_prior_usd: number | null
  new_joiner_count: number; new_joiner_growth_pct: number | null; nj_revenue_now_usd: number | null; nj_revenue_prior_usd: number | null
  agent_recovery_pct: number | null
  zero_seller_recovery_pct: number | null; zero_seller_was_count: number | null; zero_seller_recovered_count: number | null
  pip_recovery_pct: number | null; pip_concluded_this_month: number
  qa_score: number | null; has_trainer_activity: boolean; trainer_score: number | null; total_score: number | null
}): AuditorRankingRow {
  return {
    auditorId: r.auditor_id, auditorName: r.auditor_name, agentsAssigned: r.agents_assigned,
    auditsDone: r.audits_done, auditTarget: r.audit_target, auditPct: r.audit_pct,
    coachingCompleted: r.coaching_completed, coachingScheduled: r.coaching_scheduled,
    coachingTargetTotal: r.coaching_target_total, coachingPct: r.coaching_pct,
    salesGrowthPct: r.sales_growth_pct,
    revenueNowUsd: r.revenue_now_usd === null ? null : Number(r.revenue_now_usd),
    revenuePriorUsd: r.revenue_prior_usd === null ? null : Number(r.revenue_prior_usd),
    newJoinerCount: r.new_joiner_count, newJoinerGrowthPct: r.new_joiner_growth_pct,
    njRevenueNowUsd: r.nj_revenue_now_usd === null ? null : Number(r.nj_revenue_now_usd),
    njRevenuePriorUsd: r.nj_revenue_prior_usd === null ? null : Number(r.nj_revenue_prior_usd),
    agentRecoveryPct: r.agent_recovery_pct,
    zeroSellerRecoveryPct: r.zero_seller_recovery_pct,
    zeroSellerWasCount: r.zero_seller_was_count,
    zeroSellerRecoveredCount: r.zero_seller_recovered_count,
    pipRecoveryPct: r.pip_recovery_pct,
    pipConcludedThisMonth: r.pip_concluded_this_month,
    qaScore: r.qa_score, hasTrainerActivity: r.has_trainer_activity, trainerScore: r.trainer_score,
    totalScore: r.total_score,
  }
}

export async function loadAuditorRanking(from: Date, to: Date, view: QaRankingView = 'team'): Promise<AuditorRankingRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_auditor_ranking', { p_from: from.toISOString(), p_to: to.toISOString(), p_view: view })
  if (error) throw new Error(`Could not load the auditor ranking: ${error.message}`)
  return (data ?? []).map(fromRow)
}

/** One row per OJT COHORT (everyone who started OJT together under the same trainer), not per
 *  trainer per period — schema_120's cohort-attribution rebuild, 2026-11-29. A cohort is
 *  attributed to the week it STARTED (cohortStart), scored and paid only once every trainee in
 *  it has reached a final state (unresolvedTotal === 0) — "a batch's grade stays with the trainer
 *  who ran it and the week it started, even if payment lands a few days late" (Jamil's confirmed
 *  Option B). An unresolved cohort still shows its headcounts but carries null score/eligible/payout. */
export interface TrainerScoreRow {
  trainerId: string
  trainerName: string
  cohortStart: string // ISO date (the cohort's shared ojt_start_date)
  traineesTotal: number
  eligibleTotal: number
  unresolvedTotal: number
  certified: number
  notCertified: number
  discontinued: number
  certificationPct: number | null
  attritionPct: number | null
  revenueTargetUsd: number | null
  revenueActualUsd: number | null
  revenueAchievementPct: number | null
  trainerScore: number | null
  eligible: boolean | null
  floorUsed: number
  revenueSharePct: number
  estimatedIncentiveBdt: number | null
}

/** qa_trainer_score() — Super Admin / QA Manager only (schema_120). A separate "Trainer's
 *  performance" section, never merged into the auditor leaderboard above — "don't match trainer
 *  with QAs" (Jamil, 2026-11-26). Rows exist only for cohorts whose ojt_start_date falls in
 *  [from, to) — not hardcoded to any one trainer. */
export async function loadTrainerScores(from: Date, to: Date): Promise<TrainerScoreRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_trainer_score', { p_from: from.toISOString(), p_to: to.toISOString() })
  if (error) throw new Error(`Could not load trainer performance: ${error.message}`)
  return (data ?? []).map((r: {
    trainer_id: string; trainer_name: string; cohort_start: string
    trainees_total: number; eligible_total: number; unresolved_total: number
    certified: number; not_certified: number; discontinued: number
    certification_pct: number | null; attrition_pct: number | null
    revenue_target_usd: number | null; revenue_actual_usd: number | null; revenue_achievement_pct: number | null
    trainer_score: number | null; eligible: boolean | null; floor_used: number
    revenue_share_pct: number; estimated_incentive_bdt: number | null
  }) => ({
    trainerId: r.trainer_id, trainerName: r.trainer_name, cohortStart: r.cohort_start,
    traineesTotal: r.trainees_total, eligibleTotal: r.eligible_total, unresolvedTotal: r.unresolved_total,
    certified: r.certified, notCertified: r.not_certified, discontinued: r.discontinued,
    certificationPct: r.certification_pct, attritionPct: r.attrition_pct,
    revenueTargetUsd: r.revenue_target_usd === null ? null : Number(r.revenue_target_usd),
    revenueActualUsd: r.revenue_actual_usd === null ? null : Number(r.revenue_actual_usd),
    revenueAchievementPct: r.revenue_achievement_pct, trainerScore: r.trainer_score, eligible: r.eligible,
    floorUsed: Number(r.floor_used), revenueSharePct: Number(r.revenue_share_pct),
    estimatedIncentiveBdt: r.estimated_incentive_bdt === null ? null : Number(r.estimated_incentive_bdt),
  }))
}

export async function loadCoachingTarget(): Promise<number | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('qa_coaching_targets').select('weekly_target').is('effective_to', null).maybeSingle()
  if (error) throw new Error(`Could not load the coaching target: ${error.message}`)
  return data?.weekly_target ?? null
}

export async function loadImpactWeights(): Promise<ImpactWeights | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('qa_impact_weights')
    .select('w_audit, w_coaching, w_sales_growth, w_vintage_target, w_agent_recovery, w_zero_seller, w_new_joiner_growth')
    .is('effective_to', null)
    .maybeSingle()
  if (error) throw new Error(`Could not load the Impact Report weights: ${error.message}`)
  if (!data) return null
  return {
    audit: data.w_audit, coaching: data.w_coaching, salesGrowth: data.w_sales_growth,
    vintageTarget: data.w_vintage_target, agentRecovery: data.w_agent_recovery, zeroSeller: data.w_zero_seller,
    newJoinerGrowth: data.w_new_joiner_growth ?? 0,
  }
}

export interface ChannelProgressRow {
  channel: string
  agentsCount: number
  auditsDone: number
  auditTarget: number
  auditsPct: number | null
}

export async function loadChannelProgress(from: Date, to: Date, view: QaRankingView = 'team'): Promise<ChannelProgressRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_channel_progress', { p_from: from.toISOString(), p_to: to.toISOString(), p_view: view })
  if (error) throw new Error(`Could not load channel-wise progress: ${error.message}`)
  return (data ?? []).map((r: { channel: string; agents_count: number; audits_done: number; audit_target: number; audits_pct: number | null }) => ({
    channel: r.channel,
    agentsCount: r.agents_count,
    auditsDone: r.audits_done,
    auditTarget: r.audit_target,
    auditsPct: r.audits_pct,
  }))
}

// ── Daily Activity (schema_095, 2026-10-12) ──
// A day-by-day breakdown (Sat -> today, the current sales week) of what each QA Auditor
// actually did — audits, coaching, Sample Checks — not a single "today" number. Used by the
// QA Auditor dashboard's quick "Today" strip and the "Daily" tab on This Week's QA Progress.
export type DailyMetric = 'audits' | 'coaching' | 'sampleChecks'

export interface DailyActivityRow {
  auditorId: string
  auditorName: string
  day: string // ISO date, Dhaka calendar day
  auditsDone: number
  coachingDone: number
  sampleChecksDone: number
}

export async function loadDailyActivity(view: QaRankingView = 'team'): Promise<DailyActivityRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_daily_activity', { p_view: view })
  if (error) throw new Error(`Could not load daily activity: ${error.message}`)
  return (data ?? []).map((r: {
    auditor_id: string; auditor_name: string; day: string
    audits_done: number; coaching_done: number; sample_checks_done: number
  }) => ({
    auditorId: r.auditor_id, auditorName: r.auditor_name, day: r.day,
    auditsDone: r.audits_done, coachingDone: r.coaching_done, sampleChecksDone: r.sample_checks_done,
  }))
}

export function dailyMetricValue(row: DailyActivityRow, metric: DailyMetric): number {
  return metric === 'audits' ? row.auditsDone : metric === 'coaching' ? row.coachingDone : row.sampleChecksDone
}

// ============================================================
// Impact Score Portal (schema_132, 2026-12-13) — one trimmed screen per
// role (Sales Coach / Trainer / Deputy Manager): just the parameters
// that currently carry weight, this week's/month's score, and the
// resulting payout — with every weight and payout rate editable.
// Reuses every function/table already built for the backtests; this
// file only adds the handful of loaders the portal itself needs.
// ============================================================

export interface PayoutTierRow {
  tierMinScore: number
  revenueSharePct: number
}

/** qa_incentive_payout_tiers (schema_128) — Sales Coach's own weekly tiers. */
export async function loadIncentivePayoutTiers(): Promise<PayoutTierRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('qa_incentive_payout_tiers')
    .select('tier_min_score, revenue_share_pct')
    .is('effective_to', null)
    .order('tier_min_score', { ascending: true })
  if (error) throw new Error(`Could not load the Sales Coach payout tiers: ${error.message}`)
  return (data ?? []).map((r) => ({ tierMinScore: Number(r.tier_min_score), revenueSharePct: Number(r.revenue_share_pct) }))
}

/** dm_payout_tiers (schema_129) — Deputy Manager's own weekly coaching tiers (independent dial). */
export async function loadDmPayoutTiers(): Promise<PayoutTierRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('dm_payout_tiers')
    .select('tier_min_score, revenue_share_pct')
    .is('effective_to', null)
    .order('tier_min_score', { ascending: true })
  if (error) throw new Error(`Could not load the Deputy Manager payout tiers: ${error.message}`)
  return (data ?? []).map((r) => ({ tierMinScore: Number(r.tier_min_score), revenueSharePct: Number(r.revenue_share_pct) }))
}

export interface DmTs3pTierRow {
  vintageLabel: string
  level: number
  monthlyMinRevUsd: number
  managerRatePct: number
  tlRatePct: number
}

/** dm_ts3p_tiers (schema_134) — Deputy Manager's real vintage-banded TS3P monthly tiers. */
export async function loadDmTs3pTiers(): Promise<DmTs3pTierRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('dm_ts3p_tiers')
    .select('vintage_label, level, monthly_min_rev_usd, manager_rate_pct, tl_rate_pct')
    .is('effective_to', null)
    .order('monthly_min_rev_usd', { ascending: true })
  if (error) throw new Error(`Could not load the TS3P incentive tiers: ${error.message}`)
  return (data ?? []).map((r) => ({
    vintageLabel: r.vintage_label,
    level: r.level,
    monthlyMinRevUsd: Number(r.monthly_min_rev_usd),
    managerRatePct: Number(r.manager_rate_pct),
    tlRatePct: Number(r.tl_rate_pct),
  }))
}

export interface IncentivePayoutRow {
  auditorId: string
  auditorName: string
  totalScore: number | null
  eligible: boolean
  coachedRevenueUsd: number | null
  payoutRatePct: number | null
  payoutBdt: number | null
}

/** qa_incentive_payouts() (schema_128, widened schema_139) — Sales Coach's real ৳ payout for the
 *  given period. p_view: 'mine' (a qa_auditor's own row only) or 'team' (everyone — the only
 *  option for super_admin/qa_manager, same My view / Team view shape as loadAuditorRanking). */
export async function loadIncentivePayouts(from: Date, to: Date, view: QaRankingView = 'team'): Promise<IncentivePayoutRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_incentive_payouts', { p_from: from.toISOString(), p_to: to.toISOString(), p_floor: null, p_view: view })
  if (error) throw new Error(`Could not load the Sales Coach payouts: ${error.message}`)
  return (data ?? []).map((r: {
    auditor_id: string; auditor_name: string; total_score: number | null; eligible: boolean
    coached_revenue_usd: number | null; payout_rate_pct: number | null; payout_bdt: number | null
  }) => ({
    auditorId: r.auditor_id, auditorName: r.auditor_name, totalScore: r.total_score, eligible: r.eligible,
    coachedRevenueUsd: r.coached_revenue_usd === null ? null : Number(r.coached_revenue_usd),
    payoutRatePct: r.payout_rate_pct === null ? null : Number(r.payout_rate_pct),
    payoutBdt: r.payout_bdt === null ? null : Number(r.payout_bdt),
  }))
}

export interface TrainerWeights { certification: number; revenue: number; discontinuation: number }

/** qa_trainer_weights (schema_120). */
export async function loadTrainerWeights(): Promise<TrainerWeights | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('qa_trainer_weights')
    .select('w_certification, w_revenue, w_discontinuation')
    .is('effective_to', null)
    .maybeSingle()
  if (error) throw new Error(`Could not load the Trainer weights: ${error.message}`)
  if (!data) return null
  return { certification: Number(data.w_certification), revenue: Number(data.w_revenue), discontinuation: Number(data.w_discontinuation) }
}

export interface IncentiveSettings {
  eligibilityFloor: number
  trainerRevenueSharePct: number
}

/** qa_incentive_settings (schema_120) — shared eligibility floor (Sales Coach + Trainer) and
 *  Trainer's flat revenue-share %. (payout_rate_l2_pct/_l3_pct are retired — superseded by
 *  dm_ts3p_tiers, schema_134/138 — the columns still exist for reference but are no longer
 *  read or exposed here.) */
export async function loadIncentiveSettings(): Promise<IncentiveSettings | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('qa_incentive_settings')
    .select('eligibility_floor, trainer_revenue_share_pct')
    .is('effective_to', null)
    .maybeSingle()
  if (error) throw new Error(`Could not load the incentive settings: ${error.message}`)
  if (!data) return null
  return {
    eligibilityFloor: Number(data.eligibility_floor),
    trainerRevenueSharePct: Number(data.trainer_revenue_share_pct),
  }
}

export interface DmScorecardWeights {
  ts3pTarget: number
  zeroSellerCoaching: number
  pipCoaching: number
  reauditCompletion: number
  eligibilityFloor: number
  coachingSessionWeight: number
  coachingRecoveryWeight: number
  reauditQuotaPerCoachWeekly: number
}

/** dm_scorecard_weights (schema_126). */
export async function loadDmScorecardWeights(): Promise<DmScorecardWeights | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('dm_scorecard_weights')
    .select('w_ts3p_target, w_zero_seller_coaching, w_pip_coaching, w_reaudit_completion, eligibility_floor, coaching_session_weight, coaching_recovery_weight, reaudit_quota_per_coach_weekly')
    .is('effective_to', null)
    .maybeSingle()
  if (error) throw new Error(`Could not load the Deputy Manager scorecard weights: ${error.message}`)
  if (!data) return null
  return {
    ts3pTarget: Number(data.w_ts3p_target), zeroSellerCoaching: Number(data.w_zero_seller_coaching),
    pipCoaching: Number(data.w_pip_coaching), reauditCompletion: Number(data.w_reaudit_completion),
    eligibilityFloor: Number(data.eligibility_floor), coachingSessionWeight: Number(data.coaching_session_weight),
    coachingRecoveryWeight: Number(data.coaching_recovery_weight), reauditQuotaPerCoachWeekly: Number(data.reaudit_quota_per_coach_weekly),
  }
}

/** dm_payout_settings (schema_126) — Deputy Manager's own $/underperformer deduction on the TS3P stream. */
export async function loadDmUnderperformerDeduction(): Promise<number | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('dm_payout_settings').select('underperformer_deduction_usd').is('effective_to', null).maybeSingle()
  if (error) throw new Error(`Could not load the Deputy Manager underperformer deduction: ${error.message}`)
  return data ? Number(data.underperformer_deduction_usd) : null
}

export interface DeputyManagerOption { id: string; name: string }

/** Active qa_manager-role users — there is one real Deputy Manager today, but this is written
 *  generically (same reasoning as dm_owned_teams, schema_126) so a second never needs a code change. */
export async function loadDeputyManagers(): Promise<DeputyManagerOption[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('users').select('id, name').eq('role', 'qa_manager').eq('is_active', true).order('name')
  if (error) throw new Error(`Could not load Deputy Managers: ${error.message}`)
  return data ?? []
}

export interface DmWeeklyRow {
  dmId: string
  dmName: string
  weekStart: string
  zeroSellerCoachingPct: number | null
  pipCoachingPct: number | null
  reauditCompletionPct: number | null
  totalScore: number | null
  eligible: boolean
  coachedAgentCount: number
  coachedRevenueUsd: number | null
  payoutRatePct: number | null
  payoutUsd: number | null
}

/** qa_dm_weekly_score() + qa_dm_coaching_payout() (schema_130) — the weekly Zero-Seller/PIP/Re-Audit
 *  third of the Deputy Manager's scorecard (TS3P revenue is a separate, monthly stream — see
 *  loadDmMonthlyTs3p below). One row for one Deputy Manager, one sales week. */
export async function loadDmWeekly(dmId: string, weekStart: Date): Promise<DmWeeklyRow | null> {
  const supabase = await getSupabaseServer()
  const weekDate = weekStart.toISOString().slice(0, 10)
  const [scoreRes, payoutRes] = await Promise.all([
    supabase.rpc('qa_dm_weekly_score', { p_dm_id: dmId, p_week_start: weekDate }),
    supabase.rpc('qa_dm_coaching_payout', { p_dm_id: dmId, p_week_start: weekDate }),
  ])
  if (scoreRes.error) throw new Error(`Could not load the Deputy Manager's weekly score: ${scoreRes.error.message}`)
  if (payoutRes.error) throw new Error(`Could not load the Deputy Manager's weekly payout: ${payoutRes.error.message}`)
  const s = scoreRes.data?.[0]
  const p = payoutRes.data?.[0]
  if (!s) return null
  return {
    dmId: s.dm_id, dmName: s.dm_name, weekStart: s.week_start,
    zeroSellerCoachingPct: s.zero_seller_coaching_pct, pipCoachingPct: s.pip_coaching_pct,
    reauditCompletionPct: s.reaudit_completion_pct, totalScore: s.total_score, eligible: s.eligible,
    coachedAgentCount: p?.coached_agent_count ?? 0,
    coachedRevenueUsd: p?.coached_revenue_usd === null || p?.coached_revenue_usd === undefined ? null : Number(p.coached_revenue_usd),
    payoutRatePct: p?.payout_rate_pct === null || p?.payout_rate_pct === undefined ? null : Number(p.payout_rate_pct),
    payoutUsd: p?.payout_usd === null || p?.payout_usd === undefined ? null : Number(p.payout_usd),
  }
}

export interface DmMonthlyTs3pRow {
  dmId: string
  dmName: string
  month: string
  totalRevenueUsd: number
  tierEarningsUsd: number
  underperformerCount: number
  deductionUsd: number
  netPayoutUsd: number
}

/** qa_dm_payout() (schema_126/129) — the TS3P revenue-share stream. Monthly by design (Jamil,
 *  2026-12-12: "payment on TS3P revenue is monthly calculation"), never gated on the weekly score. */
export async function loadDmMonthlyTs3p(dmId: string, month: Date): Promise<DmMonthlyTs3pRow | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('qa_dm_payout', { p_dm_id: dmId, p_month: month.toISOString().slice(0, 10) })
  if (error) throw new Error(`Could not load the Deputy Manager's TS3P payout: ${error.message}`)
  const r = data?.[0]
  if (!r) return null
  return {
    dmId: r.dm_id, dmName: r.dm_name, month: r.month,
    totalRevenueUsd: Number(r.total_revenue_usd), tierEarningsUsd: Number(r.tier_earnings_usd),
    underperformerCount: r.underperformer_count, deductionUsd: Number(r.deduction_usd), netPayoutUsd: Number(r.net_payout_usd),
  }
}

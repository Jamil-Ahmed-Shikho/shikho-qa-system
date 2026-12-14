import { BackLink } from '@/components/common/BackLink'
import { CoachingTargetForm } from '@/components/admin/qa-ranking/CoachingTargetForm'
import { ImpactWeightsForm } from '@/components/admin/qa-ranking/ImpactWeightsForm'
import { getAuthUser } from '@/lib/auth/auth.service'
import {
  isMissingQaRankingSchema, loadAuditorRanking, loadCoachingTarget, loadDeputyManagers, loadDmWeekly,
  loadImpactWeights, loadIncentivePayouts, loadTrainerScores,
  type AuditorRankingRow, type IncentivePayoutRow, type QaRankingView, type TrainerScoreRow,
} from '@/lib/qa-ranking/qa-ranking.service'
import { PERIOD_OPTIONS, describeRange, parsePeriod, periodRange, salesWeekStart } from '@/lib/dates/sales-week'
import { formatUsd } from '@/lib/money/usd'
import Link from 'next/link'

const DAY_MS = 24 * 60 * 60 * 1000
const th: React.CSSProperties = { textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em', padding: '6px 6px', borderBottom: '1px solid var(--border)', lineHeight: 1.3 }
const td: React.CSSProperties = { fontSize: '13px', padding: '8px 6px', borderBottom: '1px solid var(--border)', verticalAlign: 'top', whiteSpace: 'nowrap' }
const pct = (v: number | null) => (v === null ? '—' : `${v}%`)
const dmDateLabel = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }).format(d)
const dmUsd = (v: number | null) => (v === null ? '—' : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`)

const STATUS_BANDS: { min: number; label: string; color: string }[] = [
  { min: 90, label: 'Outstanding', color: 'var(--status-green)' },
  { min: 80, label: 'Excellent', color: 'var(--status-green)' },
  { min: 70, label: 'Good', color: 'var(--brand)' },
  { min: 60, label: 'Needs Improvement', color: 'var(--highlight)' },
  { min: -Infinity, label: 'Critical', color: 'var(--alert)' },
]
function impactStatus(score: number | null): { label: string; color: string } | null {
  if (score === null) return null
  return STATUS_BANDS.find((b) => score >= b.min) ?? null
}

function MiniBar({ value, color }: { value: number | null; color?: string }) {
  if (value === null) return <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>—</span>
  const width = Math.max(0, Math.min(100, value))
  const barColor = color ?? (value >= 90 ? 'var(--status-green)' : value >= 70 ? 'var(--brand)' : value >= 50 ? 'var(--highlight)' : 'var(--alert)')
  return (
    <div style={{ width: '64px' }}>
      <div style={{ height: '6px', borderRadius: 'var(--radius-pill)', background: 'var(--surface-1)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${width}%`, background: barColor, borderRadius: 'var(--radius-pill)' }} />
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{value}%</div>
    </div>
  )
}

function ViewToggle({ view, base, period }: { view: QaRankingView; base: string; period: string }) {
  const tab = (v: QaRankingView, text: string) => (
    <Link
      href={`${base}?period=${period}&view=${v}`}
      aria-current={view === v ? 'page' : undefined}
      style={{
        padding: '6px 14px', fontSize: '13px', textDecoration: 'none', borderRadius: 'var(--radius-pill)',
        borderWidth: '1px', borderStyle: 'solid', borderColor: view === v ? 'var(--brand)' : 'var(--border)',
        background: view === v ? 'var(--brand)' : 'transparent', color: view === v ? '#fff' : 'inherit',
      }}
    >
      {text}
    </Link>
  )
  return <div style={{ display: 'flex', gap: '8px' }}>{tab('mine', 'My view')}{tab('team', 'Team view')}</div>
}

export default async function QaAuditorRankingPage({ searchParams }: { searchParams: Promise<{ period?: string; view?: string }> }) {
  const sp = await searchParams
  const period = parsePeriod(sp.period)
  const range = periodRange(period)
  // Growth %'s own "the period before" — same span, immediately preceding (matches qa_auditor_ranking()'s v_prior_from).
  const priorRange = { from: new Date(range.from.getTime() - (range.to.getTime() - range.from.getTime())), to: range.from }
  const user = await getAuthUser()
  const isAuditor = user?.role === 'qa_auditor'
  const view: QaRankingView = sp.view === 'mine' || sp.view === 'team' ? sp.view : isAuditor ? 'mine' : 'team'

  let rows: AuditorRankingRow[] = []
  let coachingTarget: number | null = null
  let impactWeights: Awaited<ReturnType<typeof loadImpactWeights>> = null
  let trainerRows: TrainerScoreRow[] = []
  // Deputy Manager's own weekly score, shown alongside Sales Coach and Trainer on this same
  // page (Jamil, 2026-12-14) — the last 3 completed sales weeks, same fixed window the Impact
  // Score Portal uses, independent of the period picker above (which is Sales Coach-specific).
  let dmWeeklyRows: { week: Date; row: Awaited<ReturnType<typeof loadDmWeekly>> }[] = []
  // Sales Coach's own real payout (coached revenue + tier rate + ৳ amount), for the same period
  // as the ranking table above — was only ever on the separate Impact Score Portal (Jamil,
  // 2026-12-14). Scoped by the same My view / Team view toggle as the ranking table (schema_139).
  let payoutRows: IncentivePayoutRow[] = []
  let failure: unknown = null
  try {
    rows = await loadAuditorRanking(range.from, range.to, view)
    payoutRows = await loadIncentivePayouts(range.from, range.to, view)
    if (!isAuditor) {
      coachingTarget = await loadCoachingTarget()
      impactWeights = await loadImpactWeights()
      trainerRows = await loadTrainerScores(range.from, range.to)
      const deputyManagers = await loadDeputyManagers()
      const thisWeekStart = salesWeekStart(new Date())
      const dmWeeks = [1, 2, 3].map((n) => new Date(thisWeekStart.getTime() - n * 7 * DAY_MS))
      for (const dm of deputyManagers) {
        for (const w of dmWeeks) dmWeeklyRows.push({ week: w, row: await loadDmWeekly(dm.id, w) })
      }
    }
  } catch (err) {
    failure = err
    if (!isMissingQaRankingSchema(err)) console.error(err)
  }
  const dmWeeklyFlat = dmWeeklyRows.filter((r) => r.row !== null) as { week: Date; row: NonNullable<typeof dmWeeklyRows[number]['row']> }[]
  const payoutByAuditor = new Map(payoutRows.map((p) => [p.auditorId, p]))
  const sorted = [...rows].sort((a, b) => (b.totalScore ?? -1) - (a.totalScore ?? -1))
  // A metric at weight 0 is still computed (never destroyed) but no longer earns a column on this
  // table — raising its weight above 0 again (ImpactWeightsForm) brings it straight back, no code
  // change needed either way (Jamil, 2026-11-26).
  const showAgentRecovery = (impactWeights?.agentRecovery ?? 0) > 0
  const showNewJoinerGrowth = (impactWeights?.newJoinerGrowth ?? 0) > 0
  // Zero-Seller Recovery dropped to weight 0 (Line Manager feedback, 2026-12-10) — same
  // "computed, never destroyed, but off the table once un-weighted" treatment as Agent
  // Recovery/Vintage Target above. Defaults to shown (true) when weights haven't loaded yet,
  // matching this column's own pre-existing behaviour, not a silent hide on a load failure.
  const showZeroSeller = impactWeights === null || impactWeights.zeroSeller > 0

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Auditor&apos;s Impact Report</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 20px', maxWidth: '740px' }}>
        A weighted Total Score per Sales Coach, from whichever metrics currently carry weight (admin-configurable
        below) — a metric with nothing to measure this period is skipped entirely (never counted as 0), and the
        remaining weights are shared out among whatever does apply. Based on which agents are tagged to each
        coach (&ldquo;Sales Coach&rdquo; field on their profile). A coach who also trains agents gets their
        score blended with their Trainer score for that period — see &ldquo;Trainer&apos;s performance&rdquo;
        below. Coached Revenue and Payout are this same period&apos;s real ৳ figures, from the tier the
        Total Score clears (admin-configurable below).
      </p>

      {!isMissingQaRankingSchema(failure) && !isAuditor && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '20px' }}>
          <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '14px 16px' }}>
            <CoachingTargetForm current={coachingTarget} />
          </div>
          <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '14px 16px' }}>
            <ImpactWeightsForm current={impactWeights} />
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginBottom: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }} role="tablist" aria-label="Period">
          {PERIOD_OPTIONS.map((p) => (
            <Link key={p.value} href={`/reports/qa-auditor-ranking?period=${p.value}&view=${view}`} role="tab" aria-selected={period === p.value}
              style={{ padding: '6px 14px', fontSize: '13px', textDecoration: 'none', borderRadius: 'var(--radius-pill)', fontWeight: period === p.value ? 600 : 400, background: period === p.value ? 'var(--brand)' : 'var(--surface-1)', color: period === p.value ? 'white' : 'var(--text-secondary)' }}>
              {p.label}
            </Link>
          ))}
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', alignSelf: 'center' }}>{describeRange(range)}</span>
        </div>
        {isAuditor && <ViewToggle view={view} base="/reports/qa-auditor-ranking" period={period} />}
      </div>

      {failure ? (
        isMissingQaRankingSchema(failure) ? (
          <div role="alert" style={{ padding: '16px 20px', borderRadius: 'var(--radius-md)', background: 'var(--highlight-light)', border: '1px solid var(--highlight)', fontSize: '14px' }}>
            <b>This database change hasn&apos;t been applied yet.</b> Run <code>supabase/schema_093_qa_auditor_impact_report.sql</code> (after 092) and <code>supabase/schema_120_qa_incentive_v2.sql</code> (after 093), then reload.
          </div>
        ) : (
          <div role="alert" style={{ color: 'var(--alert)', fontSize: '14px' }}>Could not be loaded right now. Try again shortly.</div>
        )
      ) : sorted.length === 0 ? (
        <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '32px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>
          {isAuditor && view === 'mine' ? 'You are not marked active as a Sales Coach, or nothing has been recorded for you yet.' : 'No active Sales Coaches on record yet.'}
        </div>
      ) : (
        <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '8px 10px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
            <thead>
              <tr>
                <th style={th}>Auditor</th>
                <th style={th}>Agents</th>
                <th style={th}>Audit %</th>
                <th style={th}>Coaching %</th>
                <th style={th}>Growth %</th>
                {showNewJoinerGrowth && <th style={th} title="Same growth calculation, scoped to agents in their 1st Month or 1-3 Months vintage">New-Joiner Growth %</th>}
                {showAgentRecovery && <th style={th}>Agent Recovery %</th>}
                {showZeroSeller && <th style={th}>Zero-Seller %</th>}
                <th style={th}>Total Score</th>
                <th style={th}>Coached Revenue</th>
                <th style={th}>Payout (৳)</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => {
                const status = impactStatus(r.totalScore)
                return (
                  <tr key={r.auditorId}>
                    <td style={td}><b>{r.auditorName}</b></td>
                    <td style={td}>{r.agentsAssigned}</td>
                    <td style={td} title={`${r.auditsDone} done of ${r.auditTarget} target`}>{pct(r.auditPct)}</td>
                    <td style={td} title={`${r.coachingCompleted} completed of ${r.coachingScheduled} scheduled${r.coachingTargetTotal !== null ? ` (target ${r.coachingTargetTotal})` : ''}`}>{pct(r.coachingPct)}</td>
                    <td
                      style={td}
                      title={r.revenueNowUsd === null || r.revenuePriorUsd === null
                        ? 'No agents assigned — nothing to compare'
                        : `${formatUsd(r.revenueNowUsd)} (${describeRange(range)}) vs ${formatUsd(r.revenuePriorUsd)} (${describeRange(priorRange)}) — the period immediately before, same length`}
                    >
                      {pct(r.salesGrowthPct)}
                    </td>
                    {showNewJoinerGrowth && (
                      <td
                        style={td}
                        title={r.njRevenueNowUsd === null || r.njRevenuePriorUsd === null
                          ? `${r.newJoinerCount} new-joiner agent(s) — nothing to compare`
                          : `${formatUsd(r.njRevenueNowUsd)} (${describeRange(range)}) vs ${formatUsd(r.njRevenuePriorUsd)} (${describeRange(priorRange)}), ${r.newJoinerCount} agent(s) in 1st Month / 1-3 Months`}
                      >
                        {pct(r.newJoinerGrowthPct)}
                      </td>
                    )}
                    {showAgentRecovery && (
                      <td style={td} title="Of agents Red/Yellow just before the period, who's since recovered to Green">{pct(r.agentRecoveryPct)}</td>
                    )}
                    {showZeroSeller && (
                      <td
                        style={td}
                        title={r.zeroSellerWasCount === null
                          ? 'No agents assigned — nothing to compare'
                          : `${r.zeroSellerRecoveredCount} of ${r.zeroSellerWasCount} recovered — was a zero-seller just before the period, no longer one by its end`}
                      >
                        {pct(r.zeroSellerRecoveryPct)}
                      </td>
                    )}
                    <td style={{ ...td, whiteSpace: 'normal' }}>
                      <div
                        style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}
                        title={r.hasTrainerActivity ? `Blended: QA score ${pct(r.qaScore)} + Trainer score ${pct(r.trainerScore)}, averaged` : undefined}
                      >
                        <MiniBar value={r.totalScore} color={status?.color} />
                        {status && (
                          <span style={{ fontSize: '10px', fontWeight: 600, color: status.color, whiteSpace: 'nowrap' }}>{status.label}</span>
                        )}
                        {r.hasTrainerActivity && (
                          <span style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>QA+Trainer blend</span>
                        )}
                      </div>
                    </td>
                    {(() => {
                      const p = payoutByAuditor.get(r.auditorId)
                      return (
                        <>
                          <td style={td}>{p ? dmUsd(p.coachedRevenueUsd) : '—'}</td>
                          <td style={td} title={p?.eligible ? `${p.payoutRatePct}% tier` : 'Below floor'}>
                            <b>{p ? `৳${(p.payoutBdt ?? 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}` : '—'}</b>
                          </td>
                        </>
                      )
                    })()}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {!isMissingQaRankingSchema(failure) && !isAuditor && trainerRows.length > 0 && (
        <div style={{ marginTop: '28px' }}>
          <h2 style={{ fontSize: '17px', fontWeight: 600, margin: '0 0 4px' }}>Trainer&apos;s performance</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 14px', maxWidth: '760px' }}>
            Separate from the Impact Score above, and scored per OJT COHORT (everyone who started together
            under the same trainer) rather than per calendar period — a cohort is credited to the week it
            started, and only scored once every trainee in it has reached a final state, even if that takes a
            few days into the next week (re-training included). Anyone here who also shows up in the table
            above (a dual-role auditor) has already had a resolved cohort&apos;s score averaged into their
            Total Score there — this is where that number comes from.
          </p>
          <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '8px 10px', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
              <thead>
                <tr>
                  <th style={th}>Cohort started</th>
                  <th style={th}>Trainer</th>
                  <th style={th}>Trainees</th>
                  <th style={th} title="Of trainees who reached a certify/not-certify decision (discontinuations excluded here — see Attrition), % certified">Certification %</th>
                  <th style={th} title="Of all trainees in the cohort, % who discontinued — initial 6-day or during re-training, counted the same">Attrition %</th>
                  <th style={th} title="Eligible trainees' real revenue vs. the flat $/trainee target, from OJT start to their own resolution date">Revenue Achievement %</th>
                  <th style={th}>Trainer Score</th>
                  <th style={th} title="At or above the eligibility floor — only once the cohort has fully resolved">Eligible</th>
                  <th style={th}>Est. incentive</th>
                </tr>
              </thead>
              <tbody>
                {trainerRows.map((t) => {
                  const pending = t.unresolvedTotal > 0
                  return (
                    <tr key={`${t.trainerId}-${t.cohortStart}`}>
                      <td style={td}>{t.cohortStart}</td>
                      <td style={td}><b>{t.trainerName}</b></td>
                      <td style={td} title={`${t.eligibleTotal} completed the 6-day OJT of ${t.traineesTotal} who started`}>{t.traineesTotal}</td>
                      <td style={td} title={`${t.certified} certified of ${t.certified + t.notCertified} who reached a decision`}>{pct(t.certificationPct)}</td>
                      <td style={td} title={`${t.discontinued} discontinued (any stage) of ${t.certified + t.notCertified + t.discontinued} concluded`}>{pct(t.attritionPct)}</td>
                      <td
                        style={td}
                        title={t.revenueActualUsd === null || t.revenueTargetUsd === null
                          ? `${t.eligibleTotal} eligible trainee(s) — nothing to compare yet`
                          : `${formatUsd(t.revenueActualUsd)} earned vs ${formatUsd(t.revenueTargetUsd)} target (${t.eligibleTotal} eligible trainees)`}
                      >
                        {pct(t.revenueAchievementPct)}
                      </td>
                      <td style={td}>{pending ? <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Still resolving</span> : <MiniBar value={t.trainerScore} />}</td>
                      <td style={td}>{pending ? '—' : t.eligible ? 'Yes' : 'No'}</td>
                      <td style={td} title={`${t.revenueSharePct}% of this cohort's own revenue`}>
                        {pending || t.estimatedIncentiveBdt === null ? '—' : `৳${t.estimatedIncentiveBdt.toLocaleString()}`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!isMissingQaRankingSchema(failure) && !isAuditor && (
        <div style={{ marginTop: '28px' }}>
          <h2 style={{ fontSize: '17px', fontWeight: 600, margin: '0 0 4px' }}>Deputy Manager&apos;s performance</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 14px', maxWidth: '760px' }}>
            Separate from the Impact Score above, and scored per SALES WEEK rather than the period picker —
            the last 3 completed sales weeks, same as the Impact Score Portal. Zero-Seller/PIP Coaching and
            Re-Audit Completion, weighted into a weekly Total Score and paid as a % of coached revenue;
            TS3P revenue share is a separate, monthly stream — see the Impact Score Portal for weights,
            tiers and the TS3P table.
          </p>
          <div style={{ background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '8px 10px', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
              <thead>
                <tr>
                  <th style={th}>Sales week</th>
                  <th style={th}>Deputy Manager</th>
                  <th style={th}>Zero-Seller %</th>
                  <th style={th}>PIP %</th>
                  <th style={th}>Re-Audit %</th>
                  <th style={th}>Total Score</th>
                  <th style={th}>Eligible</th>
                  <th style={th}>Payout</th>
                </tr>
              </thead>
              <tbody>
                {dmWeeklyFlat.length === 0 ? (
                  <tr><td style={td} colSpan={8}>No Deputy Manager on record yet.</td></tr>
                ) : dmWeeklyFlat.map(({ week, row }) => (
                  <tr key={`${dmDateLabel(week)}-${row.dmId}`}>
                    <td style={td}>{dmDateLabel(week)}</td>
                    <td style={td}><b>{row.dmName}</b></td>
                    <td style={td}>{pct(row.zeroSellerCoachingPct)}</td>
                    <td style={td}>{pct(row.pipCoachingPct)}</td>
                    <td style={td}>{pct(row.reauditCompletionPct)}</td>
                    <td style={td}>{pct(row.totalScore)}</td>
                    <td style={td}>{row.eligible ? `Yes (${row.payoutRatePct}% tier)` : 'Below floor'}</td>
                    <td style={td}><b>{dmUsd(row.payoutUsd)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

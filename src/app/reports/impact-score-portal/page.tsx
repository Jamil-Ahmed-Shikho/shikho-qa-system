import { BackLink } from '@/components/common/BackLink'
import { ImpactWeightsForm } from '@/components/admin/qa-ranking/ImpactWeightsForm'
import { TrainerWeightsForm } from '@/components/admin/qa-ranking/TrainerWeightsForm'
import { IncentiveSettingsForm } from '@/components/admin/qa-ranking/IncentiveSettingsForm'
import { PayoutTiersForm } from '@/components/admin/qa-ranking/PayoutTiersForm'
import { DmScorecardWeightsForm } from '@/components/admin/qa-ranking/DmScorecardWeightsForm'
import { DmUnderperformerForm } from '@/components/admin/qa-ranking/DmUnderperformerForm'
import { DmTs3pTiersForm } from '@/components/admin/qa-ranking/DmTs3pTiersForm'
import { getAuthUser } from '@/lib/auth/auth.service'
import { salesWeekStart } from '@/lib/dates/sales-week'
import {
  isMissingQaRankingSchema, loadImpactWeights, loadIncentivePayoutTiers, loadIncentivePayouts,
  loadTrainerWeights, loadIncentiveSettings, loadTrainerScores,
  loadDmScorecardWeights, loadDmPayoutTiers, loadDmUnderperformerDeduction, loadDeputyManagers,
  loadDmWeekly, loadDmMonthlyTs3p, loadDmTs3pTiers,
} from '@/lib/qa-ranking/qa-ranking.service'

const DAY_MS = 24 * 60 * 60 * 1000

const card: React.CSSProperties = { background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '16px 18px' }
const sectionTitle: React.CSSProperties = { fontSize: '19px', fontWeight: 700, margin: '0 0 4px' }
const subTitle: React.CSSProperties = { fontSize: '14px', fontWeight: 600, margin: '18px 0 8px' }
const th: React.CSSProperties = { textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em', padding: '6px 8px', borderBottom: '1px solid var(--border)' }
const td: React.CSSProperties = { fontSize: '13px', padding: '7px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
const pctCell = (v: number | null) => (v === null ? '—' : `${v}%`)
const dateLabel = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }).format(d)
const monthLabel = (iso: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' }).format(new Date(iso))
const bdt = (v: number | null) => (v === null ? '—' : `৳${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}`)
const usd = (v: number | null) => (v === null ? '—' : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`)

function Pill({ ok, label }: { ok: boolean; label?: string }) {
  return (
    <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: 'var(--radius-pill)', background: ok ? 'var(--status-green)' : 'var(--surface-1)', color: ok ? '#fff' : 'var(--text-muted)' }}>
      {label ?? (ok ? 'Eligible' : 'Not yet')}
    </span>
  )
}

export default async function ImpactScorePortalPage() {
  const user = await getAuthUser()
  const canEdit = !!user && ['super_admin', 'qa_manager'].includes(user.role)
  const now = new Date()
  const thisWeekStart = salesWeekStart(now)
  // Last 3 COMPLETED sales weeks — not the one still in progress.
  const weeks = [1, 2, 3].map((n) => new Date(thisWeekStart.getTime() - n * 7 * DAY_MS))
  const months = [0, 1, 2].map((n) => new Date(now.getFullYear(), now.getMonth() - n, 1))
  const trainerFrom = new Date(now.getTime() - 45 * DAY_MS)

  let failure: unknown = null
  let impactWeights: Awaited<ReturnType<typeof loadImpactWeights>> = null
  let coachTiers: Awaited<ReturnType<typeof loadIncentivePayoutTiers>> = []
  let coachWeeks: { week: Date; rows: Awaited<ReturnType<typeof loadIncentivePayouts>> }[] = []
  let trainerWeights: Awaited<ReturnType<typeof loadTrainerWeights>> = null
  let incentiveSettings: Awaited<ReturnType<typeof loadIncentiveSettings>> = null
  let trainerRows: Awaited<ReturnType<typeof loadTrainerScores>> = []
  let dmWeights: Awaited<ReturnType<typeof loadDmScorecardWeights>> = null
  let dmTiers: Awaited<ReturnType<typeof loadDmPayoutTiers>> = []
  let dmDeduction: number | null = null
  let deputyManagers: Awaited<ReturnType<typeof loadDeputyManagers>> = []
  let dmWeeklyRows: { week: Date; row: Awaited<ReturnType<typeof loadDmWeekly>> }[] = []
  let dmMonthlyRows: { month: Date; row: Awaited<ReturnType<typeof loadDmMonthlyTs3p>> }[] = []
  let dmTs3pTiers: Awaited<ReturnType<typeof loadDmTs3pTiers>> = []

  try {
    ;[impactWeights, coachTiers, trainerWeights, incentiveSettings, dmWeights, dmTiers, dmDeduction, deputyManagers, dmTs3pTiers] = await Promise.all([
      loadImpactWeights(), loadIncentivePayoutTiers(), loadTrainerWeights(), loadIncentiveSettings(),
      loadDmScorecardWeights(), loadDmPayoutTiers(), loadDmUnderperformerDeduction(), loadDeputyManagers(), loadDmTs3pTiers(),
    ])
    coachWeeks = await Promise.all(weeks.map(async (w) => ({ week: w, rows: await loadIncentivePayouts(w, new Date(w.getTime() + 7 * DAY_MS)) })))
    trainerRows = await loadTrainerScores(trainerFrom, now)
    for (const dm of deputyManagers) {
      for (const w of weeks) dmWeeklyRows.push({ week: w, row: await loadDmWeekly(dm.id, w) })
      for (const m of months) dmMonthlyRows.push({ month: m, row: await loadDmMonthlyTs3p(dm.id, m) })
    }
  } catch (err) {
    failure = err
    if (!isMissingQaRankingSchema(err)) console.error(err)
  }

  if (failure) {
    return (
      <div>
        <BackLink href="/dashboard" label="Dashboard" />
        {isMissingQaRankingSchema(failure) ? (
          <div role="alert" style={{ padding: '16px 20px', borderRadius: 'var(--radius-md)', background: 'var(--highlight-light)', border: '1px solid var(--highlight)', fontSize: '14px' }}>
            <b>This database change hasn&apos;t been applied yet.</b> Apply <code>supabase/schema_132_impact_score_portal_setters.sql</code> (after the other incentive schema files), then reload.
          </div>
        ) : (
          <div role="alert" style={{ color: 'var(--alert)', fontSize: '14px' }}>Could not be loaded right now. Try again shortly.</div>
        )}
      </div>
    )
  }

  const showNewJoiner = (impactWeights?.newJoinerGrowth ?? 0) > 0
  const dmWeeklyFlat = dmWeeklyRows.filter((r) => r.row !== null) as { week: Date; row: NonNullable<typeof dmWeeklyRows[number]['row']> }[]
  const dmMonthlyFlat = dmMonthlyRows.filter((r) => r.row !== null) as { month: Date; row: NonNullable<typeof dmMonthlyRows[number]['row']> }[]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
      <div>
        <BackLink href="/dashboard" label="Dashboard" />
        <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Impact Score Portal</h1>
        <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: 0, maxWidth: '760px' }}>
          Only the parameters that currently carry weight, the score they produce, and the payout that follows —
          for Sales Coach, Trainer and Deputy Manager. Every weight and every payout rate below is editable and
          takes effect from the next computation; a period that already paid is never rewritten.
        </p>
      </div>

      {/* ───────── Sales Coach ───────── */}
      <section style={card}>
        <h2 style={sectionTitle}>Sales Coach</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Weighted Total Score, paid weekly as a % of that week&apos;s coached-agent revenue.</p>

        <h3 style={subTitle}>Parameters &amp; weights</h3>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Audit %{impactWeights ? ` (${impactWeights.audit})` : ''} &middot; Coaching %{impactWeights ? ` (${impactWeights.coaching})` : ''} &middot; Sales Growth %{impactWeights ? ` (${impactWeights.salesGrowth})` : ''}
          {showNewJoiner && impactWeights ? ` · New-Joiner Growth % (${impactWeights.newJoinerGrowth})` : ''}
        </div>
        {canEdit ? <ImpactWeightsForm current={impactWeights} /> : <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Only a Super Admin or Deputy Manager can edit weights.</div>}

        <h3 style={subTitle}>Payout tiers (% of coached revenue, paid in ৳)</h3>
        {canEdit ? <PayoutTiersForm kind="coach" current={coachTiers} currency="BDT" /> : (
          <ul style={{ fontSize: '13px', margin: 0, paddingLeft: '18px' }}>
            {coachTiers.map((t) => <li key={t.tierMinScore}>Score ≥ {t.tierMinScore} → {t.revenueSharePct}%</li>)}
          </ul>
        )}

        <h3 style={subTitle}>Last 3 sales weeks — real activity, applied to the formula above</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Sales week</th><th style={th}>Coach</th><th style={th}>Total Score</th><th style={th}>Status</th><th style={th}>Coached revenue</th><th style={th}>Payout</th></tr></thead>
            <tbody>
              {coachWeeks.every((w) => w.rows.length === 0) ? (
                <tr><td style={td} colSpan={6}>No real activity in the last 3 sales weeks yet.</td></tr>
              ) : coachWeeks.flatMap(({ week, rows }) =>
                [...rows].sort((a, b) => (b.totalScore ?? -1) - (a.totalScore ?? -1)).map((r) => (
                  <tr key={`${dateLabel(week)}-${r.auditorId}`}>
                    <td style={td}>{dateLabel(week)}</td>
                    <td style={td}><b>{r.auditorName}</b></td>
                    <td style={td}>{pctCell(r.totalScore)}</td>
                    <td style={td}><Pill ok={r.eligible} label={r.eligible ? `${r.payoutRatePct}% tier` : 'Below floor'} /></td>
                    <td style={td}>{usd(r.coachedRevenueUsd)}</td>
                    <td style={td}><b>{bdt(r.payoutBdt)}</b></td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ───────── Trainer ───────── */}
      <section style={card}>
        <h2 style={sectionTitle}>Trainer</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Scored per OJT cohort (everyone who started together), paid once the cohort fully resolves — flat % of that cohort&apos;s own revenue.</p>

        <h3 style={subTitle}>Parameters &amp; weights</h3>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Certification %{trainerWeights ? ` (${trainerWeights.certification})` : ''} &middot; Revenue Achievement %{trainerWeights ? ` (${trainerWeights.revenue})` : ''} &middot; Attrition (inverse) %{trainerWeights ? ` (${trainerWeights.discontinuation})` : ''}
        </div>
        {canEdit ? <TrainerWeightsForm current={trainerWeights} /> : <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Only a Super Admin or Deputy Manager can edit weights.</div>}

        <h3 style={subTitle}>Payout rate &amp; eligibility floor</h3>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Flat {incentiveSettings ? `${incentiveSettings.trainerRevenueSharePct}%` : '—'} of a resolved cohort&apos;s revenue, once the Trainer Score clears the shared eligibility floor ({incentiveSettings ? incentiveSettings.eligibilityFloor : '—'}).
        </div>
        {canEdit && <IncentiveSettingsForm current={incentiveSettings} />}

        <h3 style={subTitle}>Cohorts resolved in the last 45 days</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Cohort started</th><th style={th}>Trainer</th><th style={th}>Trainees</th><th style={th}>Trainer Score</th><th style={th}>Status</th><th style={th}>Est. incentive</th></tr></thead>
            <tbody>
              {trainerRows.length === 0 ? (
                <tr><td style={td} colSpan={6}>No cohorts in this window.</td></tr>
              ) : trainerRows.map((t) => {
                const pending = t.unresolvedTotal > 0
                return (
                  <tr key={`${t.trainerId}-${t.cohortStart}`}>
                    <td style={td}>{t.cohortStart}</td>
                    <td style={td}><b>{t.trainerName}</b></td>
                    <td style={td}>{t.traineesTotal}</td>
                    <td style={td}>{pending ? '—' : pctCell(t.trainerScore)}</td>
                    <td style={td}>{pending ? <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Still resolving</span> : <Pill ok={!!t.eligible} />}</td>
                    <td style={td}><b>{pending || t.estimatedIncentiveBdt === null ? '—' : bdt(t.estimatedIncentiveBdt)}</b></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ───────── Deputy Manager ───────── */}
      <section style={card}>
        <h2 style={sectionTitle}>Deputy Manager</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
          Two independent streams: Zero-Seller/PIP Coaching + Re-Audit Completion, scored and paid WEEKLY; TS3P
          revenue share, scored and paid MONTHLY and never gated on the weekly score.
        </p>

        <h3 style={subTitle}>Weekly parameters &amp; weights</h3>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Zero-Seller Coaching %{dmWeights ? ` (${dmWeights.zeroSellerCoaching})` : ''} &middot; PIP Coaching %{dmWeights ? ` (${dmWeights.pipCoaching})` : ''} &middot; Re-Audit Completion %{dmWeights ? ` (${dmWeights.reauditCompletion})` : ''}
          {dmWeights && dmWeights.ts3pTarget > 0 ? ` · TS3P Revenue Target % (${dmWeights.ts3pTarget})` : ' — TS3P Revenue Target % is weighted 0 here (it is paid separately, monthly, below)'}
        </div>
        {canEdit ? <DmScorecardWeightsForm current={dmWeights} /> : <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Only a Super Admin or Deputy Manager can edit weights.</div>}

        <h3 style={subTitle}>Weekly payout tiers (% of coached revenue, paid in USD)</h3>
        {canEdit ? <PayoutTiersForm kind="dm" current={dmTiers} currency="USD" /> : (
          <ul style={{ fontSize: '13px', margin: 0, paddingLeft: '18px' }}>
            {dmTiers.map((t) => <li key={t.tierMinScore}>Score ≥ {t.tierMinScore} → {t.revenueSharePct}%</li>)}
          </ul>
        )}

        <h3 style={subTitle}>Last 3 sales weeks — real score, from what has actually been logged</h3>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 6px' }}>
          Zero-Seller/PIP show &ldquo;&mdash;&rdquo; because no coaching session has ever been logged against this
          mechanism yet — there is nothing to track until that system exists (see &ldquo;Coaching tracking system&rdquo;
          below). Re-Audit reads 0% the same way: no re-audit has been logged either. A separate, clearly-labelled
          what-if (assuming every real zero-seller/PIP agent that week was briefed) was worked out by hand for the
          backtest slides — it is not wired into this live score, since this tool will eventually drive real payout.
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Sales week</th><th style={th}>Deputy Manager</th><th style={th}>Zero-Seller %</th><th style={th}>PIP %</th><th style={th}>Re-Audit %</th><th style={th}>Total Score</th><th style={th}>Status</th><th style={th}>Payout</th></tr></thead>
            <tbody>
              {dmWeeklyFlat.length === 0 ? (
                <tr><td style={td} colSpan={8}>No Deputy Manager on record yet.</td></tr>
              ) : dmWeeklyFlat.map(({ week, row }) => (
                <tr key={`${dateLabel(week)}-${row.dmId}`}>
                  <td style={td}>{dateLabel(week)}</td>
                  <td style={td}><b>{row.dmName}</b></td>
                  <td style={td}>{pctCell(row.zeroSellerCoachingPct)}</td>
                  <td style={td}>{pctCell(row.pipCoachingPct)}</td>
                  <td style={td}>{pctCell(row.reauditCompletionPct)}</td>
                  <td style={td}>{pctCell(row.totalScore)}</td>
                  <td style={td}><Pill ok={row.eligible} label={row.eligible ? `${row.payoutRatePct}% tier` : 'Below floor'} /></td>
                  <td style={td}><b>{usd(row.payoutUsd)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--text-muted)', background: 'var(--surface-1)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', marginTop: '8px' }}>
          <b>Coaching tracking system — not built yet.</b> Zero-Seller/PIP coaching and re-audit assignments have no
          screen to log them, which is why the parameters above always read 0. This needs its own design before it can
          score for real.
        </div>

        <h3 style={subTitle}>TS3P revenue share — monthly, separate rates</h3>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
          Per TS3P agent, per month: whichever vintage-banded level their own revenue clears sets the rate (table below) · ${dmDeduction ?? '—'} deducted per agent below their own vintage&apos;s monthly floor.
        </div>
        {canEdit ? (
          <div style={{ marginBottom: '10px' }}>
            <DmTs3pTiersForm current={dmTs3pTiers} />
          </div>
        ) : (
          <div style={{ overflowX: 'auto', marginBottom: '10px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Vintage</th><th style={th}>Level</th><th style={th}>Monthly min. revenue</th><th style={th}>Manager rate</th><th style={th}>TL rate (not yet used)</th></tr></thead>
              <tbody>
                {dmTs3pTiers.map((t) => (
                  <tr key={`${t.vintageLabel}-${t.level}`}>
                    <td style={td}>{t.vintageLabel}</td>
                    <td style={td}>{t.level}</td>
                    <td style={td}>{usd(t.monthlyMinRevUsd)}</td>
                    <td style={td}><b>{t.managerRatePct}%</b></td>
                    <td style={td}>{t.tlRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', background: 'var(--surface-1)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', marginBottom: '10px' }}>
          The TL rate has no incentive stream to pay it yet — that&apos;s a separate build for an actual Team Leader role.
          The &quot;DM TS3P rate&quot; fields below are no longer used by this calculation — they&apos;re kept only for the eligibility floor and the Trainer revenue share.
          Revenue below counts an agent&apos;s real sales in a month even if they&apos;ve since left TS3P — someone with zero real activity that month, and no longer active, is excluded rather than counted as an underperformer.
        </div>
        {canEdit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <IncentiveSettingsForm current={incentiveSettings} />
            <DmUnderperformerForm current={dmDeduction} />
          </div>
        )}
        <div style={{ overflowX: 'auto', marginTop: '10px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Month</th><th style={th}>Deputy Manager</th><th style={th}>Revenue</th><th style={th}>Underperformers</th><th style={th}>Net payout</th></tr></thead>
            <tbody>
              {dmMonthlyFlat.length === 0 ? (
                <tr><td style={td} colSpan={5}>No Deputy Manager on record yet.</td></tr>
              ) : dmMonthlyFlat.map(({ month, row }) => (
                <tr key={`${monthLabel(row.month)}-${row.dmId}`}>
                  <td style={td}>{monthLabel(row.month)}</td>
                  <td style={td}><b>{row.dmName}</b></td>
                  <td style={td}>{usd(row.totalRevenueUsd)}</td>
                  <td style={td}>{row.underperformerCount}</td>
                  <td style={td}><b>{usd(row.netPayoutUsd)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

import Link from 'next/link'
import { getAuthUser } from '@/lib/auth/auth.service'
import { isMissingQaRankingSchema, loadAuditorRanking, loadImpactWeights, loadIncentivePayouts } from '@/lib/qa-ranking/qa-ranking.service'
import { impactStatus, pct } from '@/lib/qa-ranking/impact-presentation'
import { periodRange } from '@/lib/dates/sales-week'

const barTrack: React.CSSProperties = { height: '5px', borderRadius: 'var(--radius-pill)', background: 'var(--surface-1)', overflow: 'hidden' }

function MiniMetric({ label, value }: { label: string; value: number | null }) {
  const width = value === null ? 0 : Math.max(0, Math.min(100, value))
  const color = value === null ? 'var(--text-muted)' : value >= 90 ? 'var(--status-green)' : value >= 70 ? 'var(--brand)' : value >= 50 ? 'var(--highlight)' : 'var(--alert)'
  return (
    <div style={{ minWidth: '110px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '3px' }}>
        <span>{label}</span><span>{pct(value)}</span>
      </div>
      <div style={barTrack}><div style={{ height: '100%', width: `${width}%`, background: color, borderRadius: 'var(--radius-pill)' }} /></div>
    </div>
  )
}

/**
 * A compact, personal "how am I doing" glance for the Sales Coach's own dashboard — the same
 * Total Score, weighted metrics and payout the full Impact Report (/reports/qa-auditor-ranking)
 * computes, for just this coach, this sales week. Deliberately independent of the dashboard's own
 * My view / Team view toggle (there is only ever one "your own" score, whichever view is picked)
 * and shown only to an actual Sales Coach — a QA Manager/Super Admin browsing this same shared
 * dashboard page has no personal row here, so nothing renders for them (the full report, linked
 * below, is where they see everyone's). A load failure or a not-yet-active Sales Coach (no row
 * yet) is swallowed quietly — same supplementary-info treatment TodayActivityStrip already uses.
 */
export async function ImpactScoreGlance() {
  const user = await getAuthUser()
  if (user?.role !== 'qa_auditor') return null

  const range = periodRange('this_week')
  try {
    const [rows, payouts, weights] = await Promise.all([
      loadAuditorRanking(range.from, range.to, 'mine'),
      loadIncentivePayouts(range.from, range.to, 'mine'),
      loadImpactWeights(),
    ])
    const r = rows[0]
    if (!r) return null
    const payout = payouts.find((p) => p.auditorId === r.auditorId) ?? null
    const status = impactStatus(r.totalScore)
    const showNewJoinerGrowth = (weights?.newJoinerGrowth ?? 0) > 0

    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '12px', flexWrap: 'wrap' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 600, margin: 0 }}>Your impact score</h3>
          <Link href="/reports/qa-auditor-ranking" style={{ fontSize: '13px', color: 'var(--brand)', fontWeight: 500, textDecoration: 'none' }}>
            Full report →
          </Link>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 12px' }}>This sales week — always your own, whichever view is picked above.</p>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: '100px' }}>
            <div style={{ fontSize: '30px', fontWeight: 700, lineHeight: 1, color: status?.color ?? 'inherit' }}>{r.totalScore ?? '—'}</div>
            {status && (
              <div style={{ marginTop: '6px', fontSize: '11px', fontWeight: 600, padding: '2px 10px', borderRadius: 'var(--radius-pill)', background: 'var(--surface-1)', color: status.color }}>
                {status.label}
              </div>
            )}
          </div>
          <div style={{ flex: '1', minWidth: '240px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '10px 18px' }}>
            <MiniMetric label="Audit" value={r.auditPct} />
            <MiniMetric label="Coaching" value={r.coachingPct} />
            <MiniMetric label="Sales growth" value={r.salesGrowthPct} />
            {showNewJoinerGrowth && <MiniMetric label="New-joiner growth" value={r.newJoinerGrowthPct} />}
          </div>
          <div style={{ display: 'flex', gap: '18px', paddingLeft: '18px', borderLeft: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Coached revenue</div>
              <div style={{ fontSize: '15px', fontWeight: 600 }}>
                {payout?.coachedRevenueUsd != null ? `$${payout.coachedRevenueUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Payout</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--brand)' }}>
                {payout ? `৳${(payout.payoutBdt ?? 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}` : '—'}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  } catch (err) {
    if (!isMissingQaRankingSchema(err)) console.error('ImpactScoreGlance failed:', err)
    return null
  }
}

import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { SendPeriodReportButton } from '@/components/quiz/SendPeriodReportButton'
import { Highlights, KpiRow, ReportBanner, SummaryCard } from '@/components/quiz/report-ui'
import { card } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { PERIOD_LABEL, isReportPeriod, periodDayLabel, periodRangeLabel, periodRows, type ReportPeriod } from '@/lib/quiz/period-report'
import { attendancePct, fmt } from '@/lib/quiz/report'
import { loadPeriodReport, loadPeriodSendLog } from '@/lib/quiz/report.service'

export const dynamic = 'force-dynamic'

const cell = { padding: '7px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textAlign: 'left' } as const

export default async function PeriodReportPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const sp = await searchParams
  const period: ReportPeriod = isReportPeriod(sp.period) ? sp.period : 'week'
  const [r, log] = await Promise.all([loadPeriodReport(period), loadPeriodSendLog()])
  const table = (cols: string[], rows: React.ReactNode[][]) => (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{cols.map((c) => <th key={c} style={head}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j} style={cell}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
  const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 10px' } as const
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <ReportBanner title="Weekly &amp; monthly quiz report" subtitle={r ? `${periodRangeLabel(r)} · closed quizzes only` : 'Closed quizzes only'} />
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
        {(Object.keys(PERIOD_LABEL) as ReportPeriod[]).map((p) => (
          <Link key={p} href={`/quizzes/reports?period=${p}`} style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, textDecoration: 'none', border: '1px solid var(--border)', background: p === period ? 'var(--brand)' : 'var(--paper)', color: p === period ? '#fff' : 'var(--text-secondary)' }}>{PERIOD_LABEL[p]}</Link>
        ))}
      </div>
      {!r ? <div style={card}>You don&apos;t have access to this report.</div> : (
        <>
          {r.totals.quizzes === 0 ? <div style={card}>No closed quizzes in this period.</div> : (
            <>
              <KpiRow items={[
                { label: 'Attendance', value: `${attendancePct(r.totals.attended, r.totals.slots)}%`, color: 'var(--brand)', sub: `${r.totals.attended} of ${r.totals.slots} quiz turns` },
                { label: 'Average score', value: fmt(r.totals.avg_attended), color: 'var(--brand)', sub: 'of those who attended' },
                { label: 'Quizzes', value: String(r.totals.quizzes), color: 'var(--accent)', sub: `${r.totals.agents} agents` },
              ]} />
              <Highlights rows={periodRows(r).channels} />
              <SummaryCard title="By channel" first="Channel" attendedHead="Quiz turns attended" rows={periodRows(r).channels} total={periodRows(r).total} />
              <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Day by day</h2>
                {table(['Date', 'Attended', 'Average score', ''], r.days.map((q) => [periodDayLabel(q.day), `${q.attempted}/${q.audience} (${attendancePct(q.attempted, q.audience)}%)`, fmt(q.avg_attended), <Link key="l" href={`/quizzes/day/${q.day}`} style={{ color: 'var(--brand)', fontWeight: 600 }}>Report →</Link>]))}
              </div>
              <SummaryCard title="By Team Lead" first="Team Lead" attendedHead="Quiz turns attended" rows={periodRows(r).teamLeads} total={periodRows(r).total} />
              {r.top.length > 0 && <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Leaderboard — top 10 for the period</h2>
                {table(['#', 'Agent', 'Team Lead', 'Score (missed quiz = 0)', 'Quizzes attended'], r.top.map((t, i) => [i + 1, t.name, t.tl_name, fmt(t.avg_all), `${t.attended}/${t.slots}`]))}
              </div>}
              {r.most_missed.length > 0 && <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Missed the most quizzes</h2>
                {table(['Agent', 'Team Lead', 'Channel', 'Missed'], r.most_missed.map((m) => [m.name, m.tl_name, m.channel, `${m.missed} of ${m.slots}`]))}
              </div>}
            </>
          )}
          <div style={card}>
            <h2 style={{ ...h2, margin: '0 0 6px' }}>Email this report</h2>
            <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 12px' }}>Goes to the Sales Excellence group and the COO, with the Team Leads and Managers in Cc. Sent only when you press the button.</p>
            <SendPeriodReportButton period={period} disabled={r.totals.quizzes === 0} />
            {log.length > 0 && <div style={{ marginTop: '14px', fontSize: '12.5px', color: 'var(--text-muted)' }}>{log.map((l, i) => <div key={i}>{formatDhakaDateTime(l.sentAt)} · {l.period} · {l.mode} · to {l.to.join(', ')}{l.cc.length ? ` · Cc ${l.cc.length}` : ''}</div>)}</div>}
          </div>
        </>
      )}
    </div>
  )
}

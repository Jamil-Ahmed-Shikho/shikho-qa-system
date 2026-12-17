import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { SendPeriodReportButton } from '@/components/quiz/SendPeriodReportButton'
import { card } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { PERIOD_LABEL, isReportPeriod, periodDayLabel, periodRangeLabel, type ReportPeriod } from '@/lib/quiz/period-report'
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
  const kpi = (l: string, v: string, c: string) => (
    <div style={{ ...card, flex: 1, minWidth: '130px', textAlign: 'center', padding: '12px' }}>
      <div style={{ fontSize: '24px', fontWeight: 700, color: c }}>{v}</div><div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{l}</div>
    </div>
  )
  const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 10px' } as const
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 12px' }}>Weekly &amp; monthly quiz report</h1>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
        {(Object.keys(PERIOD_LABEL) as ReportPeriod[]).map((p) => (
          <Link key={p} href={`/quizzes/reports?period=${p}`} style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, textDecoration: 'none', border: '1px solid var(--border)', background: p === period ? 'var(--brand)' : 'var(--paper)', color: p === period ? '#fff' : 'var(--text-secondary)' }}>{PERIOD_LABEL[p]}</Link>
        ))}
      </div>
      {!r ? <div style={card}>You don&apos;t have access to this report.</div> : (
        <>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 14px' }}>{periodRangeLabel(r)} · closed quizzes only — a quiz still open is not counted yet.</p>
          {r.totals.quizzes === 0 ? <div style={card}>No closed quizzes in this period.</div> : (
            <>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
                {kpi('Quizzes', String(r.totals.quizzes), 'var(--brand)')}
                {kpi('Attendance', `${attendancePct(r.totals.attended, r.totals.slots)}%`, 'var(--brand)')}
                {kpi('Avg score (attended)', fmt(r.totals.avg_attended), 'var(--brand)')}
                {kpi('Avg score (all, absent = 0)', fmt(r.totals.avg_all), 'var(--accent)')}
              </div>
              <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Quiz by quiz</h2>
                {table(['Date', 'Quiz', 'Attended', 'Avg (attended)', 'Avg (all)', ''], r.quizzes.map((q) => [periodDayLabel(q.window_start), q.title, `${q.attempted}/${q.audience} (${attendancePct(q.attempted, q.audience)}%)`, fmt(q.avg_attended), fmt(q.avg_all), <Link key="l" href={`/quizzes/${q.quiz_id}/report`} style={{ color: 'var(--brand)', fontWeight: 600 }}>Report →</Link>]))}
              </div>
              <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>By site</h2>
                {table(['Site', 'Attended', 'Attendance', 'Avg (attended)', 'Avg (all)'], r.by_site.map((s) => [s.site, `${s.attended}/${s.slots}`, `${attendancePct(s.attended, s.slots)}%`, fmt(s.avg_attended), fmt(s.avg_all)]))}
              </div>
              <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>By Team Lead</h2>
                {table(['Team Lead', 'Site', 'Agents', 'Attendance', 'Avg (attended)', 'Avg (all)'], r.by_tl.map((t) => [t.tl_name, t.site, t.agents, <span key="a" style={{ color: attendancePct(t.attended, t.slots) < 60 ? 'var(--alert)' : undefined, fontWeight: attendancePct(t.attended, t.slots) < 60 ? 700 : 400 }}>{attendancePct(t.attended, t.slots)}%</span>, fmt(t.avg_attended), fmt(t.avg_all)]))}
              </div>
              {r.top.length > 0 && <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Leaderboard — top 10 for the period</h2>
                {table(['#', 'Agent', 'Team Lead', 'Avg score', 'Quizzes'], r.top.map((t, i) => [i + 1, t.name, t.tl_name, fmt(t.avg_all), `${t.attended}/${t.slots}`]))}
              </div>}
              {r.most_missed.length > 0 && <div style={{ ...card, marginBottom: '16px' }}><h2 style={h2}>Missed the most quizzes</h2>
                {table(['Agent', 'Team Lead', 'Site', 'Missed'], r.most_missed.map((m) => [m.name, m.tl_name, m.site, `${m.missed} of ${m.slots}`]))}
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

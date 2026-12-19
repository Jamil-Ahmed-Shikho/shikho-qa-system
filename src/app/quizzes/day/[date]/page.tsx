import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { SendReportButton } from '@/components/quiz/SendReportButton'
import { Highlights, KpiRow, ReportBanner, SummaryCard } from '@/components/quiz/report-ui'
import { card } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { attendancePct, dayRows, dayTitle, fmt, fmtSecs, toLeaders } from '@/lib/quiz/report'
import { loadLeaderboard } from '@/lib/quiz/quiz.service'
import { loadDayReport, loadDaySendLog } from '@/lib/quiz/report.service'

export const dynamic = 'force-dynamic'

const cell = { padding: '7px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textAlign: 'left' } as const

export default async function QuizDayReportPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound()
  const r = await loadDayReport(date)
  if (!r) notFound()
  const log = await loadDaySendLog(date, r.sessions.map((s) => s.quiz_id))
  const leaders = toLeaders(await loadLeaderboard('week').catch(() => []))
  const att = attendancePct(r.totals.attempted, r.totals.audience)
  const table = (cols: string[], rows: React.ReactNode[][]) => (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{cols.map((c) => <th key={c} style={head}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j} style={cell}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
  const rows = dayRows(r)
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <ReportBanner title={`Daily Quiz Report — ${dayTitle(r.date)}`} subtitle={`${r.sessions.length === 1 ? '1 quiz' : `${r.sessions.length} quizzes, counted as one result`}${r.closed ? '' : ' · not all closed yet — numbers will change'}`} />
      <KpiRow items={[
        { label: 'Attendance', value: `${att}%`, color: att >= 80 ? 'var(--status-green)' : att >= 60 ? 'var(--highlight)' : 'var(--alert)', sub: `${r.totals.attempted} of ${r.totals.audience} agents` },
        { label: 'Average score', value: fmt(r.totals.avg_attended), color: 'var(--brand)', sub: 'of those who attended' },
        { label: 'Average time', value: fmtSecs(r.totals.avg_secs), color: 'var(--accent)', sub: 'minutes per quiz' },
      ]} />
      <Highlights rows={rows.channels} />
      <SummaryCard title="By channel" first="Channel" attendedHead="Attended" rows={rows.channels} total={rows.total} />
      <SummaryCard title="By Team Lead" first="Team Lead" attendedHead="Attended" rows={rows.teamLeads} total={rows.total} />
      <div style={{ ...card, marginBottom: '16px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Quizzes on this day</h2>
        {table(['Quiz', 'Live', 'Attended'], r.sessions.map((s) => [<Link key="q" href={`/quizzes/${s.quiz_id}`} style={{ color: 'var(--brand)', fontWeight: 600 }}>{s.title}</Link>, `${formatDhakaDateTime(s.window_start)} – ${formatDhakaDateTime(s.window_end)}`, `${s.attempted}/${s.audience}`]))}
      </div>
      <div style={{ ...card, marginBottom: '16px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Absent — scored 0 ({r.totals.audience - r.totals.attempted})</h2>
        {r.absentees.length === 0 ? <p style={{ margin: 0, fontSize: '14px', color: 'var(--status-green)' }}>Everyone attended.</p> : table(['Agent', 'Team Lead', 'Channel'], r.absentees.map((a) => [a.name, a.tl_name, a.channel]))}
        {r.totals.audience - r.totals.attempted > r.absentees.length && <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0 0' }}>Showing the first {r.absentees.length}.</p>}
      </div>
      {r.top.length > 0 && (
        <div style={{ ...card, marginBottom: '16px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Top scorers</h2>
          {table(['#', 'Agent', 'Team Lead', 'Score', 'Time'], r.top.map((t, i) => [i + 1, t.name, t.tl_name, fmt(t.pct), fmtSecs(t.secs)]))}
        </div>
      )}
      {leaders.length > 0 && (
        <div style={{ ...card, marginBottom: '16px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Leaderboard — this sales week so far (top 10)</h2>
          {table(['#', 'Agent', 'Team Lead', 'Average score', 'Quizzes attended'], leaders.map((l, i) => [i + 1, l.name, l.tl_name, fmt(l.avg), `${l.taken}/${l.total}`]))}
        </div>
      )}
      {r.hardest.length > 0 && (
        <div style={{ ...card, marginBottom: '16px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Hardest questions</h2>
          {table(['Question', 'Correct', 'Answered'], r.hardest.map((q) => [q.question_text, `${q.correct_pct}%`, q.answered]))}
        </div>
      )}

      <div style={card}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 6px' }}>Email this report</h2>
        <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
          Goes to the Sales Excellence group and the COO, with the Team Leads and Managers of these agents in Cc. Sent only when you press the button.
        </p>
        <SendReportButton date={date} closed={r.closed} sentBefore={log.some((l) => l.mode === 'live')} />
        {log.length > 0 && (
          <div style={{ marginTop: '14px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
            {log.map((l, i) => <div key={i}>{formatDhakaDateTime(l.sentAt)} · {l.mode} · to {l.to.join(', ')}{l.cc.length ? ` · Cc ${l.cc.length}` : ''}</div>)}
          </div>
        )}
      </div>
    </div>
  )
}

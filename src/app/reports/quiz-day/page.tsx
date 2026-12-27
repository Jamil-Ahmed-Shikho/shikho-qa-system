import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { KpiRow, ReportBanner } from '@/components/quiz/report-ui'
import { card } from '@/components/quiz/ui'
import { STATE_LABEL, dayPeople, daySummary, dhakaToday } from '@/lib/quiz/day'
import { loadDayAttendance } from '@/lib/quiz/trend.service'

export const dynamic = 'force-dynamic'

const cell = { padding: '8px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)', textAlign: 'left' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' } as const
const field = { padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--paper)', color: 'var(--text-primary)', fontSize: '13.5px' } as const
const fieldLabel = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' } as const
const button = { padding: '8px 16px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, border: 'none', background: 'var(--brand)', color: '#fff', cursor: 'pointer' } as const

const fullDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const duration = (s: number | null) => (s === null ? '—' : `${Math.floor(s / 60)}m ${s % 60}s`)

export default async function QuizDayPage({ searchParams }: { searchParams: Promise<{ date?: string; tl?: string }> }) {
  const sp = await searchParams
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : dhakaToday()
  const data = await loadDayAttendance(date)
  const all = dayPeople(data?.rows ?? [])
  const tls = [...new Map(all.map((p) => [p.tlKey, p.tl])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const people = sp.tl ? all.filter((p) => p.tlKey === sp.tl) : all
  const s = daySummary(people)
  const shownQuizzes = new Set((data?.rows ?? []).filter((r) => !sp.tl || (r.tl_id ?? 'none') === sp.tl).map((r) => r.quiz_id))
  const quizzes = (data?.quizzes ?? []).filter((q) => shownQuizzes.has(q.id))
  const stillOpen = quizzes.some((q) => q.open)

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <ReportBanner title="Quiz by day" subtitle={fullDay(date)} />
      {data === null ? <div style={card}>You don&apos;t have access to this report.</div> : (
        <>
          <form key={`${date}-${sp.tl ?? ''}`} method="get" style={{ ...card, display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '16px' }}>
            <label style={fieldLabel}>Date<input type="date" name="date" defaultValue={date} style={field} /></label>
            {tls.length > 1 && (
              <label style={fieldLabel}>Team Lead<select name="tl" defaultValue={sp.tl ?? ''} style={field}>
                <option value="">All</option>{tls.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
            )}
            <button type="submit" style={button}>Show</button>
            {date !== dhakaToday() && <Link href="/reports/quiz-day" style={{ fontSize: '13.5px', color: 'var(--brand)', fontWeight: 600, paddingBottom: '8px' }}>Today</Link>}
          </form>

          {s.total === 0 ? <div style={card}>No quiz for these agents on this day.</div> : (
            <>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                {quizzes.map((q) => <div key={q.id}>{q.title} · {q.starts} to {q.closes}{q.open ? ' · open now' : ''}</div>)}
              </div>
              <KpiRow items={[
                { label: 'Attended', value: `${s.attended} of ${s.total}`, color: 'var(--brand)', sub: `${Math.round((100 * s.attended) / s.total)}%` },
                { label: stillOpen ? 'Still to attend' : 'Absent', value: String(s.missing.length), color: 'var(--alert)' },
                { label: 'Average score', value: s.average === null ? '—' : `${Math.round(s.average)}%`, color: 'var(--accent)', sub: 'of those who attended' },
              ]} />
              <div style={card}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={head}>Agent</th>{tls.length > 1 && <th style={head}>Team Lead</th>}<th style={head}>Status</th><th style={head}>Score</th><th style={head}>Correct</th><th style={head}>Time taken</th></tr></thead>
                    <tbody>{people.map((p) => (
                      <tr key={p.agentId}>
                        <td style={cell}><Link href={`/reports/quiz-agents/${p.agentId}`} style={{ color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>{p.name}</Link></td>
                        {tls.length > 1 && <td style={cell}>{p.tl}</td>}
                        <td style={{ ...cell, fontWeight: 600, color: p.state === 'attended' ? 'var(--status-green)' : p.state === 'absent' ? 'var(--alert)' : 'var(--text-secondary)' }}>{STATE_LABEL[p.state]}</td>
                        <td style={{ ...cell, fontWeight: 700 }}>{p.pct === null ? '—' : `${Math.round(p.pct)}%`}</td>
                        <td style={cell}>{p.correct === null ? '—' : `${p.correct}/${p.total}`}</td>
                        <td style={cell}>{duration(p.seconds)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

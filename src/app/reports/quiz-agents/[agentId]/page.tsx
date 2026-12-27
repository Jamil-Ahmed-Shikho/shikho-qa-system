import { BackLink } from '@/components/common/BackLink'
import { KpiRow, ReportBanner } from '@/components/quiz/report-ui'
import { card } from '@/components/quiz/ui'
import { trendRange } from '@/lib/quiz/trend'
import { loadTrendRows, loadWrongAnswers } from '@/lib/quiz/trend.service'

export const dynamic = 'force-dynamic'

const cell = { padding: '8px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)', textAlign: 'left' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' } as const
const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 10px' } as const
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default async function AgentQuizPage({ params }: { params: Promise<{ agentId: string }> }) {
  const { agentId } = await params
  const valid = /^[0-9a-f-]{36}$/i.test(agentId)
  const range = trendRange({ days: '30' })
  // The database returns only people this viewer may see, so someone else's agent comes back empty.
  const [all, wrong] = valid
    ? await Promise.all([loadTrendRows(range.from, range.to), loadWrongAnswers(range.from, range.to, { agentId })])
    : [null, []]
  const rows = (all ?? []).filter((r) => r.agent_id === agentId).reverse()
  const attended = rows.filter((r) => r.attended)
  const sum = attended.reduce((a, r) => a + Number(r.pct ?? 0), 0)

  return (
    <div>
      <BackLink href="/reports/quiz-agents" label="All agents" />
      {rows.length === 0 ? <div style={card}>No quiz results for this agent in the last 30 days.</div> : (
        <>
          <ReportBanner title={rows[0]!.name} subtitle={`Team Lead: ${rows[0]!.tl} · ${rows[0]!.channel} · last 30 days`} />
          <KpiRow items={[
            { label: 'Score (missed = 0)', value: `${Math.round(sum / rows.length)}%`, color: 'var(--brand)' },
            { label: 'Score when attended', value: attended.length ? `${Math.round(sum / attended.length)}%` : '—', color: 'var(--brand)' },
            { label: 'Quizzes attended', value: `${attended.length} of ${rows.length}`, color: 'var(--accent)' },
          ]} />
          <div style={{ ...card, marginBottom: '16px' }}>
            <h2 style={h2}>Wrong answers ({wrong.length})</h2>
            {wrong.length === 0 ? <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: 0 }}>None in the quizzes they took.</p> : wrong.map((w) => (
              <div key={`${w.day}-${w.quiz}-${w.question_id}`} style={{ borderTop: '1px solid var(--border)', padding: '10px 0', fontSize: '13.5px' }}>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{dayLabel(w.day)} · {w.quiz}{w.topic ? ` · ${w.topic}` : ''}</div>
                <div style={{ fontWeight: 600, margin: '2px 0' }}>{w.question}</div>
                <div style={{ color: 'var(--alert)' }}>{w.chosen ? `Answered: ${w.chosen}` : 'Not answered'}</div>
                <div style={{ color: 'var(--status-green)' }}>Correct: {w.correct}</div>
              </div>
            ))}
          </div>
          <div style={card}>
            <h2 style={h2}>Quiz by quiz</h2>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={head}>Date</th><th style={head}>Quiz</th><th style={head}>Result</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={`${r.day}-${r.start}-${r.quiz}`}>
                    <td style={cell}>{dayLabel(r.day)}</td><td style={cell}>{r.quiz}</td>
                    <td style={{ ...cell, color: r.attended ? undefined : 'var(--alert)', fontWeight: 600 }}>{r.attended ? `${r.score}/${r.total} (${Math.round(Number(r.pct))}%)` : 'Missed'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

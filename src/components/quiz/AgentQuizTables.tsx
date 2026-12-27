import Link from 'next/link'
import type { AgentQuizRow, HardQuestion, WeekStat } from '@/lib/quiz/agents'

const cell = { padding: '8px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)', textAlign: 'right', whiteSpace: 'nowrap' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' } as const
const left = { textAlign: 'left' } as const

function Week({ w }: { w: WeekStat }) {
  if (!w) return <span style={{ color: 'var(--text-muted)' }}>—</span>
  return (
    <>
      <strong style={{ color: w.score < 50 ? 'var(--alert)' : undefined }}>{Math.round(w.score)}%</strong>
      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{w.taken} of {w.days} days</div>
    </>
  )
}

export function AgentQuizTable({ rows, showTl }: { rows: AgentQuizRow[]; showTl: boolean }) {
  if (!rows.length) return <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: 0 }}>No closed quizzes for these agents last week or this week.</p>
  return (
    <div style={{ overflowX: 'auto', maxHeight: '520px', overflowY: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>
          <th style={{ ...head, ...left }}>Agent</th>
          {showTl && <th style={{ ...head, ...left }}>Team Lead</th>}
          <th style={head}>Last week</th><th style={head}>This week</th><th style={head}>Change</th><th style={head}>Wrong answers</th>
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.agentId}>
            <td style={{ ...cell, ...left }}>
              <Link href={`/reports/quiz-agents/${r.agentId}`} style={{ color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>{r.name}</Link>
            </td>
            {showTl && <td style={{ ...cell, ...left }}>{r.tl}</td>}
            <td style={cell}><Week w={r.lastWeek} /></td>
            <td style={cell}><Week w={r.thisWeek} /></td>
            <td style={{ ...cell, fontWeight: 700, color: r.delta === null || Math.abs(r.delta) <= 2 ? 'var(--text-muted)' : r.delta > 0 ? 'var(--status-green)' : 'var(--alert)' }}>
              {r.delta === null ? '—' : `${r.delta > 2 ? '▲ ' : r.delta < -2 ? '▼ ' : ''}${r.delta > 0 ? '+' : ''}${Math.round(r.delta)}`}
            </td>
            <td style={cell}>{r.wrong}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function HardQuestions({ items }: { items: HardQuestion[] }) {
  if (!items.length) return <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: 0 }}>No wrong answers in this period.</p>
  return (
    <ol style={{ margin: 0, paddingLeft: '20px' }}>
      {items.map((q) => (
        <li key={q.id} style={{ marginBottom: '10px', fontSize: '13.5px' }}>
          <div style={{ fontWeight: 600 }}>{q.question}</div>
          <div style={{ color: 'var(--status-green)' }}>Correct: {q.correct}</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '12.5px' }}>{q.agents} agent{q.agents === 1 ? '' : 's'} got it wrong{q.topic ? ` · ${q.topic}` : ''}</div>
        </li>
      ))}
    </ol>
  )
}

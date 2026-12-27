import Link from 'next/link'
import { AgentQuizTable, HardQuestions } from '@/components/quiz/AgentQuizTables'
import { card } from '@/components/quiz/ui'
import { agentQuizRows, hardestQuestions } from '@/lib/quiz/agents'
import { loadTrendRows, loadWrongAnswers, twoWeekRange } from '@/lib/quiz/trend.service'

const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 4px' } as const
const note = { fontSize: '12.5px', color: 'var(--text-muted)', margin: '0 0 10px' } as const

/** The Team Lead dashboard block. Scope is the signed-in person's own, decided in the database. */
export async function TeamQuizSection() {
  const range = twoWeekRange()
  let data: { rows: Awaited<ReturnType<typeof loadTrendRows>>; wrong: Awaited<ReturnType<typeof loadWrongAnswers>> } | null = null
  try {
    const [rows, wrong] = await Promise.all([loadTrendRows(range.from, range.to), loadWrongAnswers(range.from, range.to)])
    data = { rows, wrong }
  } catch (err) {
    console.error(err)
  }
  if (!data?.rows) {
    return <div style={{ ...card, marginBottom: '20px' }}><h2 style={h2}>Daily Quiz Performance</h2><p role="alert" style={{ ...note, color: 'var(--alert)' }}>Quiz results could not be loaded right now.</p></div>
  }
  return (
    <>
      <div style={{ ...card, marginBottom: '20px' }}>
        <h2 style={h2}>Daily Quiz Performance</h2>
        <p style={note}>Average score by sales week (a missed quiz counts as 0), lowest first. Open a name to see the questions they got wrong.</p>
        <AgentQuizTable rows={agentQuizRows(data.rows, data.wrong, range.thisWeekStart)} showTl={false} />
        <p style={{ margin: '10px 0 0', fontSize: '13px' }}><Link href="/reports/quiz-trend" style={{ color: 'var(--brand)', fontWeight: 600 }}>Day-by-day trend and download →</Link></p>
      </div>
      <div style={{ ...card, marginBottom: '20px' }}>
        <h2 style={h2}>Questions your team gets wrong most</h2>
        <p style={note}>Last week and this week.</p>
        <HardQuestions items={hardestQuestions(data.wrong, 5)} />
      </div>
    </>
  )
}

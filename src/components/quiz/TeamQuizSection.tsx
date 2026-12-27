import Link from 'next/link'
import { AgentQuizTable, HardQuestions } from '@/components/quiz/AgentQuizTables'
import { card } from '@/components/quiz/ui'
import { agentQuizRows, hardestQuestions } from '@/lib/quiz/agents'
import { dayPeople, daySummary, dhakaToday, type DayData } from '@/lib/quiz/day'
import { loadDayAttendance, loadTrendRows, loadWrongAnswers, twoWeekRange } from '@/lib/quiz/trend.service'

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
  // Today includes the quiz that is still open, so it loads on its own and can fail on its own.
  let today: DayData | null = null
  try {
    today = await loadDayAttendance(dhakaToday())
  } catch (err) {
    console.error(err)
  }
  if (!data?.rows) {
    return <div style={{ ...card, marginBottom: '20px' }}><h2 style={h2}>Daily Quiz Performance</h2><p role="alert" style={{ ...note, color: 'var(--alert)' }}>Quiz results could not be loaded right now.</p></div>
  }
  return (
    <>
      <TodayQuiz data={today} />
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

function TodayQuiz({ data }: { data: DayData | null }) {
  const s = daySummary(dayPeople(data?.rows ?? []))
  return (
    <div style={{ ...card, marginBottom: '20px' }}>
      <h2 style={h2}>Today&apos;s quiz</h2>
      {!data ? <p role="alert" style={{ ...note, color: 'var(--alert)' }}>Today&apos;s attendance could not be loaded right now.</p>
        : s.total === 0 ? <p style={note}>No quiz for your team today.</p>
        : (
          <>
            <p style={{ fontSize: '14px', margin: '4px 0 8px' }}>
              <strong>{s.attended} of {s.total}</strong> attended{s.average === null ? '' : <> · average score <strong>{Math.round(s.average)}%</strong></>}
            </p>
            {s.missing.length > 0 && (
              <p style={{ fontSize: '13.5px', margin: '0 0 8px' }}>
                <span style={{ fontWeight: 700, color: 'var(--alert)' }}>{s.missing.every((p) => p.state === 'absent') ? 'Absent' : 'Not attended yet'} ({s.missing.length}):</span>{' '}
                {s.missing.map((p) => p.name).join(', ')}
              </p>
            )}
          </>
        )}
      <p style={{ margin: 0, fontSize: '13px' }}><Link href="/reports/quiz-day" style={{ color: 'var(--brand)', fontWeight: 600 }}>Scores and other dates →</Link></p>
    </div>
  )
}

import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { StartQuizButton } from '@/components/quiz/StartQuizButton'
import { card, Pill } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadMyQuizzes } from '@/lib/quiz/quiz.service'
import type { MyQuiz } from '@/lib/quiz/types'

function StateBadge({ q }: { q: MyQuiz }) {
  switch (q.state) {
    case 'live': return <Pill bg="var(--accent)" color="white">Live now</Pill>
    case 'in_progress': return <Pill bg="var(--highlight-light)" color="var(--text-primary)">In progress</Pill>
    case 'upcoming': return <Pill bg="var(--surface-1)" color="var(--text-secondary)">Opens later</Pill>
    case 'done': return <Pill bg="#E5F5EC" color="var(--status-green)">Done</Pill>
    default: return <Pill bg="var(--alert-light)" color="var(--alert)">Missed</Pill>
  }
}

export default async function MyQuizzesPage() {
  let quizzes: MyQuiz[] | null = null
  try { quizzes = await loadMyQuizzes() } catch (err) { console.error(err) }

  return (
    <div>
      <BackLink href="/dashboard/agent" label="My dashboard" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>My quizzes</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 8px' }}>
        Start any time while a quiz is live. You get one attempt, and the timer starts when you press Start.
      </p>
      <p style={{ margin: '0 0 18px' }}><Link href="/leaderboard" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--brand)' }}>See the leaderboard →</Link></p>

      {quizzes === null && (
        <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>Your quizzes could not be loaded right now. This does not mean there are none — try reloading shortly.</div>
      )}
      {quizzes?.length === 0 && <div style={{ ...card, textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>No quizzes for you right now.</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {quizzes?.map((q) => (
          <div key={q.quiz_id} style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'flex-start' }}>
              <div style={{ fontSize: '16px', fontWeight: 600, overflowWrap: 'anywhere' }}>{q.title}</div>
              <StateBadge q={q} />
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '6px 0 12px' }}>
              {q.question_count} questions · {Math.round(q.duration_seconds / 60)} minutes · live {formatDhakaDateTime(q.window_start)} – {formatDhakaDateTime(q.window_end)}
            </div>
            {q.state === 'live' && <StartQuizButton quizId={q.quiz_id} resume={false} minutes={Math.round(q.duration_seconds / 60)} />}
            {q.state === 'in_progress' && q.attempt_id && <StartQuizButton quizId={q.quiz_id} resume minutes={Math.round(q.duration_seconds / 60)} />}
            {q.state === 'done' && q.attempt_id && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '22px', fontWeight: 700, color: 'var(--brand)' }}>{q.score_percent}%</span>
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{q.score} of {q.total} correct</span>
                <Link href={`/my-quizzes/${q.attempt_id}`} style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600 }}>{q.review_available ? 'See answers →' : 'Details →'}</Link>
              </div>
            )}
            {q.state === 'missed' && <div style={{ fontSize: '13.5px', color: 'var(--alert)' }}>You didn&apos;t take this quiz — it counts as 0%.</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

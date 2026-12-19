import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { RefreshWhenOpen } from '@/components/quiz/RefreshWhenOpen'
import { StartQuizButton } from '@/components/quiz/StartQuizButton'
import { card } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadMyQuizzes } from '@/lib/quiz/quiz.service'
import type { MyQuiz } from '@/lib/quiz/types'

// Entry page for the link in the calendar invite: one specific quiz, whatever state it is in.
export default async function OpenQuizPage({ params }: { params: Promise<{ quizId: string }> }) {
  const { quizId } = await params
  let quizzes: MyQuiz[] | null = null
  try { quizzes = await loadMyQuizzes() } catch (err) { console.error(err) }
  const q = quizzes?.find((x) => x.quiz_id === quizId)
  const minutes = q ? Math.round(q.duration_seconds / 60) : 0

  return (
    <div>
      <BackLink href="/my-quizzes" label="My quizzes" />
      {quizzes === null && (
        <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>This quiz could not be loaded right now. Please reload in a moment.</div>
      )}
      {quizzes && !q && (
        <div style={{ ...card, fontSize: '14px' }}>
          This quiz isn&apos;t available to you — it may not be meant for your team, or it was cancelled.{' '}
          <Link href="/my-quizzes" style={{ color: 'var(--brand)', fontWeight: 600 }}>See your quizzes →</Link>
        </div>
      )}
      {q && (
        <div style={card}>
          <h1 style={{ fontSize: '20px', fontWeight: 600, margin: '0 0 6px', overflowWrap: 'anywhere' }}>{q.title}</h1>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 14px' }}>
            {q.question_count} questions · {minutes} minutes · live {formatDhakaDateTime(q.window_start)} – {formatDhakaDateTime(q.window_end)}
          </div>
          {q.state === 'live' && <StartQuizButton quizId={q.quiz_id} resume={false} minutes={minutes} />}
          {q.state === 'in_progress' && q.attempt_id && <StartQuizButton quizId={q.quiz_id} resume minutes={minutes} />}
          {q.state === 'upcoming' && <div style={{ fontSize: '15px' }}>This quiz opens at <strong>{formatDhakaDateTime(q.window_start)}</strong>. The Take the quiz button will appear here by itself.<RefreshWhenOpen opensAt={q.window_start} nowIso={new Date().toISOString()} /></div>}
          {q.state === 'done' && q.attempt_id && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '24px', fontWeight: 700, color: 'var(--brand)' }}>{q.score_percent}%</span>
              <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{q.score} of {q.total} correct</span>
              <Link href={`/my-quizzes/${q.attempt_id}`} style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600 }}>{q.review_available ? 'See answers →' : 'Details →'}</Link>
            </div>
          )}
          {q.state === 'missed' && <div style={{ fontSize: '14px', color: 'var(--alert)' }}>This quiz has closed and you didn&apos;t take it — it counts as 0%.</div>}
        </div>
      )}
    </div>
  )
}

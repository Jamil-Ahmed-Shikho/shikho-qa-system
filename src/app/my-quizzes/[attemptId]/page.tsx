import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { QuizRunner } from '@/components/quiz/QuizRunner'
import { card } from '@/components/quiz/ui'
import { BadgePill } from '@/components/quiz/BadgePill'
import { badgeFor } from '@/lib/quiz/badges'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadAttemptReview, loadAttemptView, loadBadgeBands } from '@/lib/quiz/quiz.service'

export const dynamic = 'force-dynamic'

export default async function AttemptPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) notFound()
  const view = await loadAttemptView(attemptId)
  if (!view) notFound()

  // Still running (and the server says there is time left): the quiz itself.
  if (view.status === 'in_progress') {
    return (
      <div>
        <QuizRunner view={view} />
      </div>
    )
  }

  const { review, locked } = await loadAttemptReview(attemptId)
  const bands = await loadBadgeBands().catch(() => [])
  const minsLeft = Math.ceil((new Date(view.window_end).getTime() - Date.now()) / 60000)
  const badge = view.score_percent !== null ? badgeFor(bands, view.score_percent) : null
  return (
    <div>
      <BackLink href="/my-quizzes" label="My quizzes" />
      <div style={{ ...card, textAlign: 'center', marginBottom: '18px', padding: '26px 18px' }}>
        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{view.title}</div>
        <div style={{ fontSize: '46px', fontWeight: 700, color: 'var(--brand)', lineHeight: 1.2 }}>{view.score_percent}%</div>
        <div style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>{view.score} of {view.total} correct{view.status === 'expired' ? ' · time ran out' : ''}</div>
        {badge && <div style={{ marginTop: '10px' }}><BadgePill label={badge.label} color={badge.color} /></div>}
        <div style={{ marginTop: '12px' }}><Link href="/leaderboard" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--brand)' }}>See the leaderboard →</Link></div>
      </div>

      {locked && (
        <div style={{ ...card, fontSize: '14px', color: 'var(--text-secondary)', background: 'var(--brand-light)' }}>
          <div style={{ fontWeight: 700, color: 'var(--brand)', marginBottom: '4px' }}>Quiz submitted ✓</div>
          {minsLeft > 0 ? `Come back in about ${minsLeft} minute${minsLeft === 1 ? '' : 's'} (after ${formatDhakaDateTime(view.window_end)}) to see the correct answers.` : 'Come back in a moment to see the correct answers.'}
          {' '}They stay hidden until the quiz window closes, so nobody sees them before everyone has had a chance to attend.
        </div>
      )}

      {review && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {review.questions.map((q, n) => {
            const right = q.selected !== null && q.selected === q.correct
            return (
              <div key={q.id} style={card}>
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '8px', overflowWrap: 'anywhere' }}>{n + 1}. {q.text}</div>
                {q.options.map((o, i) => {
                  const isCorrect = i === q.correct
                  const isPicked = i === q.selected
                  return (
                    <div key={i} style={{ padding: '8px 10px', margin: '4px 0', fontSize: '14px', borderRadius: 'var(--radius-sm)', background: isCorrect ? '#E5F5EC' : isPicked ? 'var(--alert-light)' : 'transparent', color: isCorrect ? 'var(--status-green)' : isPicked ? 'var(--alert)' : 'var(--text-secondary)', fontWeight: isCorrect || isPicked ? 600 : 400 }}>
                      {o}{isCorrect ? '  ✓ correct' : isPicked ? '  ✕ your answer' : ''}
                    </div>
                  )
                })}
                {q.selected === null && <div style={{ fontSize: '13px', color: 'var(--alert)', marginTop: '4px' }}>You didn&apos;t answer this one.</div>}
                {!right && q.explanation && <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '6px' }}>Why: {q.explanation}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

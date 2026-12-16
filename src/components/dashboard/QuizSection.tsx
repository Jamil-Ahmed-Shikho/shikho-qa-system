import Link from 'next/link'
import { loadMyQuizzes } from '@/lib/quiz/quiz.service'

/** Agent dashboard: a live quiz is the first thing to see; otherwise a quiet link. Never blocks the dashboard. */
export async function QuizSection() {
  let live: { quiz_id: string; title: string; state: string }[] = []
  let failed = false
  try {
    live = (await loadMyQuizzes()).filter((q) => q.state === 'live' || q.state === 'in_progress')
  } catch (err) {
    console.error(err)
    failed = true
  }
  if (failed) return null

  if (live.length === 0) {
    return (
      <div style={{ margin: '0 0 20px' }}>
        <Link href="/my-quizzes" style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600 }}>My quizzes →</Link>
        <Link href="/leaderboard" style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600, marginLeft: '18px' }}>Leaderboard →</Link>
      </div>
    )
  }
  return (
    <Link href="/my-quizzes" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '16px 20px', marginBottom: '20px', borderRadius: 'var(--radius-md)', textDecoration: 'none', color: 'white', background: 'linear-gradient(135deg, var(--brand), var(--accent))' }}>
      <div>
        <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', opacity: 0.85 }}>QUIZ LIVE NOW</div>
        <div style={{ fontSize: '17px', fontWeight: 700 }}>{live[0].title}</div>
      </div>
      <span style={{ padding: '9px 20px', fontSize: '14px', fontWeight: 700, background: 'white', color: 'var(--brand)', borderRadius: 'var(--radius-pill)' }}>
        {live[0].state === 'in_progress' ? 'Continue →' : 'Take it now →'}
      </span>
    </Link>
  )
}

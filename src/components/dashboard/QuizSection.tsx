import Link from 'next/link'
import { rankRows, type RankedRow } from '@/lib/quiz/badges'
import { loadLeaderboard, loadMyQuizzes } from '@/lib/quiz/quiz.service'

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

  // The leaderboard is always on the dashboard, not only after finishing a quiz.
  let ranked: RankedRow[] = []
  try { ranked = rankRows(await loadLeaderboard('week')) } catch (err) { console.error(err) }
  const me = ranked.find((r) => r.is_me)
  const board = (
    <Link href="/leaderboard" style={{ display: 'block', padding: '16px 20px', marginBottom: '20px', borderRadius: 'var(--radius-md)', textDecoration: 'none', background: 'var(--paper)', border: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--accent)' }}>🏆 LEADERBOARD · THIS WEEK</div>
          <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
            {me ? `You are #${me.rank} of ${ranked.length} · ${me.avg_percent}% avg` : 'Take a quiz to get on the board'}
          </div>
        </div>
        <span style={{ padding: '8px 18px', fontSize: '14px', fontWeight: 700, background: 'var(--brand-light)', color: 'var(--brand)', borderRadius: 'var(--radius-pill)' }}>See the full board →</span>
      </div>
      {ranked.length > 0 && (
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '10px', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
          {ranked.slice(0, 3).map((r, i) => <span key={r.agent_id} style={{ fontWeight: r.is_me ? 700 : 400 }}>{['🥇', '🥈', '🥉'][i]} {r.agent_name} · {r.avg_percent}%</span>)}
        </div>
      )}
    </Link>
  )

  if (live.length === 0) {
    return (
      <>
        {board}
        <div style={{ margin: '0 0 20px' }}>
          <Link href="/my-quizzes" style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600 }}>My quizzes →</Link>
        </div>
      </>
    )
  }
  return (
    <>
    <Link href="/my-quizzes" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '16px 20px', marginBottom: '20px', borderRadius: 'var(--radius-md)', textDecoration: 'none', color: 'white', background: 'linear-gradient(135deg, var(--brand), var(--accent))' }}>
      <div>
        <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', opacity: 0.85 }}>QUIZ LIVE NOW</div>
        <div style={{ fontSize: '17px', fontWeight: 700 }}>{live[0].title}</div>
      </div>
      <span style={{ padding: '9px 20px', fontSize: '14px', fontWeight: 700, background: 'white', color: 'var(--brand)', borderRadius: 'var(--radius-pill)' }}>
        {live[0].state === 'in_progress' ? 'Continue →' : 'Take it now →'}
      </span>
    </Link>
    {board}
    </>
  )
}

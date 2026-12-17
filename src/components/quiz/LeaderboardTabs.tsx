import Link from 'next/link'

/** Switch between the two boards. */
export function LeaderboardTabs({ active }: { active: 'quiz' | 'quality' }) {
  const tab = (on: boolean) => ({ padding: '8px 18px', fontSize: '14px', fontWeight: 700, borderRadius: 'var(--radius-pill)', textDecoration: 'none', background: on ? 'var(--accent)' : 'var(--paper)', color: on ? 'white' : 'var(--text-secondary)', border: '1px solid var(--border)' }) as const
  return (
    <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
      <Link href="/leaderboard" style={tab(active === 'quiz')}>🧠 Quiz</Link>
      <Link href="/leaderboard/quality" style={tab(active === 'quality')}>📞 Call Quality</Link>
    </div>
  )
}

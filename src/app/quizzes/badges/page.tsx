import { BackLink } from '@/components/common/BackLink'
import { BadgeEditor } from '@/components/quiz/BadgeEditor'
import { card } from '@/components/quiz/ui'
import { loadBadgeBands } from '@/lib/quiz/quiz.service'

export const dynamic = 'force-dynamic'

export default async function BadgesPage() {
  const bands = await loadBadgeBands()
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Quiz badges</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 18px', maxWidth: '620px' }}>
        An agent earns the badge whose &quot;starts at&quot; score is the highest one at or below their quiz percentage. One badge must start at 0.
        Tick &quot;On leaderboard&quot; for the badges colleagues can see next to a name — agents always see their own badge.
      </p>
      <div style={card}>
        <BadgeEditor initial={bands.map((b) => ({ minPercent: b.min_percent, label: b.label, color: b.color, showOnLeaderboard: b.show_on_leaderboard }))} />
      </div>
    </div>
  )
}

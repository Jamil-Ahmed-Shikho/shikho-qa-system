import { PlaceholderDashboard } from '@/components/dashboard/PlaceholderDashboard'
import { AgentDashboardView, type AgentHomeExtras } from '@/components/dashboard/AgentDashboardView'
import { MyPipSection } from '@/components/dashboard/MyPipSection'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadAgentDashboard } from '@/lib/agents/agent-dashboard.service'
import { loadCoachingSummary, loadMonthRevenueUsd, loadQuizSummary } from '@/lib/agents/agent-home.service'
import { rankRows } from '@/lib/quiz/badges'
import { loadCallQualityLeaderboard } from '@/lib/quiz/call-quality'
import { loadLeaderboard, loadMyQuizzes } from '@/lib/quiz/quiz.service'
import type { TopRow } from '@/components/dashboard/home/Top5'
import type { MyQuiz } from '@/lib/quiz/types'
import { loadClips } from '@/lib/library/service'
import { AGENT_CARD_MIN_CLIPS } from '@/lib/library/rules'

export default async function AgentDashboardPage() {
  const user = await getAuthUser()

  // Only for an actual agent: a Team Lead or admin who lands here would
  // otherwise see this labelled "My Performance" for a role it isn't theirs.
  if (user?.role !== 'agent') {
    return <PlaceholderDashboard title="My Performance" />
  }

  const now = new Date()
  const team = user.profile.team_name ?? null
  const safe = async <T,>(p: Promise<T>, fallback: T): Promise<T> => { try { return await p } catch (err) { console.error(err); return fallback } }

  const [dashboardRes, quiz, monthRevenueUsd, coaching, liveQuiz, quizBoard, qualityBoard] = await Promise.all([
    loadAgentDashboard(user.profile.id, user.profile.name).then((d) => ({ d, failed: false }), (err) => { console.error(err); return { d: null, failed: true } }),
    loadQuizSummary(now),
    loadMonthRevenueUsd(user.profile.id, now),
    loadCoachingSummary(user.profile.id, now),
    // A quiz that is open now wins; otherwise the next one still to open.
    safe<MyQuiz | null>(loadMyQuizzes().then((l) => l.find((q) => q.state === 'in_progress' || q.state === 'live')
      ?? l.filter((q) => q.state === 'upcoming').sort((a, b) => a.window_start.localeCompare(b.window_start))[0] ?? null), null),
    safe<TopRow[]>(loadLeaderboard('week').then((rows) => rankRows(rows.filter((r) => !!team && r.team_name === team)).map((r) => ({ id: r.agent_id, rank: r.rank, name: r.agent_name, value: `${r.avg_percent}%`, isMe: r.is_me }))), []),
    safe<TopRow[]>(loadCallQualityLeaderboard('last_week', team).then((rows) => rows.map((r) => ({ id: r.agent_id, rank: r.rank, name: r.agent_name, value: `${r.avg_percent}%`, isMe: r.is_me }))), []),
  ])

  const clips = await safe(loadClips(), [])
  const coachPicks = clips.filter((c) => c.recommended_by.length > 0 && !c.listened).length
  const showLibrary = coachPicks > 0 || clips.length >= AGENT_CARD_MIN_CLIPS
  const extras: AgentHomeExtras = { showLibrary, coachPicks, quiz, monthRevenueUsd, coaching, liveQuiz, quizBoard, qualityBoard, nowIso: now.toISOString() }

  return (
    <div>
      {dashboardRes.failed || !dashboardRes.d ? (
        <div role="alert" style={{ padding: '16px 20px', borderRadius: 'var(--radius-md)', background: 'var(--alert-light)', border: '1px solid var(--alert)', color: 'var(--alert)', fontSize: '14px', marginBottom: '20px' }}>
          Your performance summary could not be loaded right now. This does not mean there is nothing to show — try reloading shortly.
        </div>
      ) : (
        <AgentDashboardView data={dashboardRes.d} extras={extras} />
      )}

      <div style={{ marginTop: '18px' }}><MyPipSection /></div>
    </div>
  )
}

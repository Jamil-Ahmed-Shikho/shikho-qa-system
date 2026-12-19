import 'server-only'
// ============================================================
// Frontline home — the agent-only extras (quiz scores, month revenue, coaching). Every read runs
// as the signed-in agent. Each part fails on its own (null) so one problem never blanks the page.
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'
import { dhakaDateStartUtc, previousSalesWeekStartDate, salesWeekStart } from '@/lib/dates/sales-week'
import { badgeFor, type BadgeBand } from '@/lib/quiz/badges'
import { loadBadgeBands } from '@/lib/quiz/quiz.service'

export interface QuizHistoryRow {
  quizId: string
  title: string
  windowStart: string
  state: 'done' | 'missed'
  attemptId: string | null
  scorePercent: number | null
  timeSeconds: number | null
  reviewAvailable: boolean
}

export interface QuizBox { avg: number | null; attended: number; total: number }

export interface AgentQuizSummary {
  thisWeek: QuizBox
  lastWeek: QuizBox
  month: QuizBox
  history: QuizHistoryRow[]   // newest first
  badge: BadgeBand | null
}

/** Average counts a missed quiz as 0, exactly like the leaderboard does. */
export function quizBox(rows: QuizHistoryRow[]): QuizBox {
  const total = rows.length
  const attended = rows.filter((r) => r.state === 'done').length
  if (total === 0) return { avg: null, attended: 0, total: 0 }
  const sum = rows.reduce((a, r) => a + (r.state === 'done' ? r.scorePercent ?? 0 : 0), 0)
  return { avg: Math.round((sum / total) * 10) / 10, attended, total }
}

export async function loadQuizSummary(now: Date = new Date()): Promise<AgentQuizSummary | null> {
  try {
    const supabase = await getSupabaseServer()
    const { data, error } = await supabase.rpc('my_quiz_history')
    if (error) throw new Error(error.message)
    const history: QuizHistoryRow[] = ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      quizId: r.quiz_id as string, title: r.title as string, windowStart: r.window_start as string,
      state: r.state === 'done' ? 'done' : 'missed', attemptId: (r.attempt_id as string | null) ?? null,
      scorePercent: r.score_percent === null ? null : Number(r.score_percent),
      timeSeconds: r.time_seconds === null ? null : Number(r.time_seconds),
      reviewAvailable: r.review_available === true,
    }))
    const thisWeekStart = salesWeekStart(now).getTime()
    const lastWeekStart = dhakaDateStartUtc(previousSalesWeekStartDate(now)).getTime()
    const dhakaNow = new Date(now.getTime() + 6 * 3600 * 1000)
    const monthStart = dhakaDateStartUtc(`${dhakaNow.getUTCFullYear()}-${String(dhakaNow.getUTCMonth() + 1).padStart(2, '0')}-01`).getTime()
    const t = (r: QuizHistoryRow) => new Date(r.windowStart).getTime()
    const month = history.filter((r) => t(r) >= monthStart)
    const monthBox = quizBox(month)
    let badge: BadgeBand | null = null
    if (monthBox.avg !== null) {
      try { badge = badgeFor(await loadBadgeBands(), monthBox.avg) } catch (err) { console.error(err) }
    }
    return {
      thisWeek: quizBox(history.filter((r) => t(r) >= thisWeekStart)),
      lastWeek: quizBox(history.filter((r) => t(r) >= lastWeekStart && t(r) < thisWeekStart)),
      month: monthBox,
      history,
      badge,
    }
  } catch (err) {
    console.error('quiz summary failed', err)
    return null
  }
}

export async function loadMonthRevenueUsd(agentId: string, now: Date = new Date()): Promise<number | null> {
  try {
    const supabase = await getSupabaseServer()
    const dhakaNow = new Date(now.getTime() + 6 * 3600 * 1000)
    const monthStart = dhakaDateStartUtc(`${dhakaNow.getUTCFullYear()}-${String(dhakaNow.getUTCMonth() + 1).padStart(2, '0')}-01`)
    const { data, error } = await supabase.rpc('agent_revenue_usd', { p_agent_id: agentId, p_from: monthStart.toISOString(), p_to: null })
    if (error) throw new Error(error.message)
    return Number(data)
  } catch (err) {
    console.error('month revenue failed', err)
    return null
  }
}

export interface CoachingSummary {
  next: { scheduledAt: string; withName: string | null } | null
  last: { scheduledAt: string; attended: boolean | null; auditId: string; focus: string[] } | null
}

export async function loadCoachingSummary(agentId: string, now: Date = new Date()): Promise<CoachingSummary | null> {
  try {
    const supabase = await getSupabaseServer()
    // A session stays "next" until it ends (15 minutes), so today's does not vanish as it starts.
    const [nextRes, lastRes] = await Promise.all([
      supabase.from('briefings').select('scheduled_at, conductor:users!briefings_conducted_by_fkey(name)')
        .eq('agent_id', agentId).eq('status', 'scheduled').gte('scheduled_at', new Date(now.getTime() - 15 * 60000).toISOString()).order('scheduled_at').limit(1).maybeSingle(),
      supabase.from('briefings').select('scheduled_at, attended, audit_id')
        .eq('agent_id', agentId).eq('status', 'completed').order('scheduled_at', { ascending: false }).limit(1).maybeSingle(),
    ])
    if (nextRes.error) throw new Error(nextRes.error.message)
    if (lastRes.error) throw new Error(lastRes.error.message)
    let focus: string[] = []
    if (lastRes.data?.audit_id) {
      const { data: fp } = await supabase.from('audit_parameter_results').select('rubric_parameters(name)').eq('audit_id', lastRes.data.audit_id).eq('passed', false)
      focus = (fp ?? []).map((p) => {
        const n = p.rubric_parameters as { name: string } | { name: string }[] | null
        return (Array.isArray(n) ? n[0]?.name : n?.name) ?? ''
      }).filter(Boolean)
    }
    const c = nextRes.data?.conductor as { name: string } | { name: string }[] | null | undefined
    return {
      next: nextRes.data ? { scheduledAt: nextRes.data.scheduled_at as string, withName: (Array.isArray(c) ? c[0]?.name : c?.name) ?? null } : null,
      last: lastRes.data ? { scheduledAt: lastRes.data.scheduled_at as string, attended: lastRes.data.attended as boolean | null, auditId: lastRes.data.audit_id as string, focus } : null,
    }
  } catch (err) {
    console.error('coaching summary failed', err)
    return null
  }
}

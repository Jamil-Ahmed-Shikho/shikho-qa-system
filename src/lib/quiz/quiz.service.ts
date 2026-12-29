// ============================================================
// SHIKHO QA SYSTEM — Daily Quiz module: server-side reads (schema_141).
// Every read runs under the signed-in person's session, so RLS and the
// SECURITY DEFINER functions decide what each role may see. A failed read
// throws a real Error (CLAUDE.md §14) — never an empty list that looks like "nothing".
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'
import { cachedRpc } from './cached-rpc'
import type { BadgeBand, LeaderboardPeriod, LeaderboardRow } from './badges'
import type {
  AttemptReview, AttemptView, MyQuiz, QuizDef, QuizQuestion, QuestionStatus,
} from './types'

export interface QuizListRow extends QuizDef {
  poolSize: number
  summary: { audience: number; started: number; completed: number; avgPercent: number | null } | null
}

export async function canManageQuizzes(): Promise<boolean> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('can_manage_quizzes')
  if (error) throw new Error(`Could not check quiz access: ${error.message}`)
  return data === true
}

export async function loadQuestions(status?: QuestionStatus): Promise<QuizQuestion[]> {
  const supabase = await getSupabaseServer()
  const base = () => supabase
    .from('quiz_questions')
    .select('id, question_text, options, correct_index, explanation, language, topic, source_ref, status, created_at')
    .order('created_at', { ascending: false })
    .limit(1000)
  // With no status, archived ones are loaded separately so they never push live questions past the row limit.
  const results = await Promise.all(status ? [base().eq('status', status)] : [base().neq('status', 'archived'), base().eq('status', 'archived')])
  for (const r of results) if (r.error) throw new Error(`Could not load questions: ${r.error.message}`)
  return results.flatMap((r) => (r.data ?? []) as QuizQuestion[])
}

export async function loadQuizzes(): Promise<QuizListRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('quizzes')
    .select('*, quiz_pool(count)')
    .order('window_start', { ascending: false })
    .limit(100)
  if (error) throw new Error(`Could not load quizzes: ${error.message}`)
  const rows = (data ?? []) as unknown as (QuizDef & { quiz_pool: { count: number }[] })[]
  return Promise.all(
    rows.map(async (r) => {
      let summary: QuizListRow['summary'] = null
      if (r.status === 'published') {
        const { data: s } = await supabase.rpc('quiz_summary', { p_quiz_id: r.id })
        const x = Array.isArray(s) ? s[0] : null
        if (x) summary = { audience: x.audience, started: x.started, completed: x.completed, avgPercent: x.avg_percent === null ? null : Number(x.avg_percent) }
      }
      const { quiz_pool, ...def } = r
      return { ...def, poolSize: quiz_pool?.[0]?.count ?? 0, summary }
    })
  )
}

export async function loadQuiz(id: string): Promise<{ quiz: QuizDef; questionIds: string[]; audience: number } | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('quizzes').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`Could not load the quiz: ${error.message}`)
  if (!data) return null
  const { data: pool, error: pErr } = await supabase.from('quiz_pool').select('question_id').eq('quiz_id', id)
  if (pErr) throw new Error(`Could not load the quiz pool: ${pErr.message}`)
  const { data: count } = await supabase.rpc('quiz_audience_count', { p_quiz_id: id })
  return { quiz: data as QuizDef, questionIds: (pool ?? []).map((p) => p.question_id as string), audience: typeof count === 'number' ? count : 0 }
}

/** How many agents have started this quiz; null when it can't be read (never shown as zero). */
export async function loadAttemptCount(id: string): Promise<number | null> {
  const supabase = await getSupabaseServer()
  const { count, error } = await supabase.from('quiz_attempts').select('id', { count: 'exact', head: true }).eq('quiz_id', id)
  return error ? null : count
}

export async function loadAgentEmails(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('users').select('email').in('id', ids)
  if (error) throw new Error(`Could not load the chosen agents: ${error.message}`)
  return (data ?? []).map((u) => u.email as string)
}

export interface PickerPerson { id: string; name: string; team_name: string | null; role: string; can_manage_quizzes: boolean }

export async function loadTeamLeadOptions(): Promise<{ id: string; name: string; team_name: string | null }[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('users')
    .select('id, name, team_name')
    .eq('role', 'team_lead').eq('is_active', true)
    .order('name').limit(500)
  if (error) throw new Error(`Could not load Team Leads: ${error.message}`)
  return data ?? []
}

/** Staff who could be given quiz-management access (admin only screen). */
export async function loadQuizManagerPeople(): Promise<PickerPerson[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('users')
    .select('id, name, team_name, role, can_manage_quizzes')
    .in('role', ['qa_auditor', 'manager', 'team_lead'])
    .eq('is_active', true)
    .order('name').limit(500)
  if (error) throw new Error(`Could not load staff: ${error.message}`)
  return (data ?? []) as PickerPerson[]
}

// ---------------- agent side ----------------

export async function loadMyQuizzes(): Promise<MyQuiz[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('my_quizzes')
  if (error) throw new Error(`Could not load your quizzes: ${error.message}`)
  return (data ?? []) as MyQuiz[]
}

export async function loadBadgeBands(): Promise<BadgeBand[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('quiz_badge_bands')
    .select('min_percent, label, color, show_on_leaderboard')
    .order('min_percent', { ascending: false })
  if (error) throw new Error(`Could not load badges: ${error.message}`)
  return (data ?? []).map((b) => ({ ...b, min_percent: Number(b.min_percent) })) as BadgeBand[]
}

export async function loadLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardRow[]> {
  // Everyone sees the same rows, so one copy is shared and kept for 5 minutes; "is it me" is worked out per person.
  let res: Awaited<ReturnType<typeof cachedRpc<Record<string, unknown>>>>
  try { res = await cachedRpc<Record<string, unknown>>(['qlb', period], 'quiz_leaderboard', { p_period: period }, false) }
  catch (e) { throw new Error(`Could not load the leaderboard: ${e instanceof Error ? e.message : String(e)}`) }
  const supabase = await getSupabaseServer()
  const { data: me } = await supabase.rpc('current_app_user_id')
  return res.rows.map((r) => ({
    agent_id: r.agent_id as string,
    agent_name: r.agent_name as string,
    site_name: (r.site_name as string | null) ?? null,
    team_name: (r.team_name as string | null) ?? null,
    team_leader_id: (r.team_leader_id as string | null) ?? null,
    team_leader_name: (r.team_leader_name as string | null) ?? null,
    quizzes_total: Number(r.quizzes_total),
    quizzes_taken: Number(r.quizzes_taken),
    avg_percent: Number(r.avg_percent),
    avg_seconds: Number(r.avg_seconds),
    is_me: !!me && r.agent_id === me,
  }))
}

export async function loadAttemptView(attemptId: string): Promise<AttemptView | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_attempt_view', { p_attempt_id: attemptId })
  if (error) {
    if (error.message.includes('Attempt not found')) return null
    throw new Error(`Could not load the quiz: ${error.message}`)
  }
  return data as AttemptView
}

/** Returns the review, or a plain reason it isn't available yet (e.g. the window is still open). */
export async function loadAttemptReview(attemptId: string): Promise<{ review: AttemptReview | null; locked: string | null }> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_attempt_review', { p_attempt_id: attemptId })
  if (error) {
    if (error.message.includes('window closes') || error.message.includes('Finish the quiz')) return { review: null, locked: error.message }
    throw new Error(`Could not load the review: ${error.message}`)
  }
  return { review: data as AttemptReview, locked: null }
}

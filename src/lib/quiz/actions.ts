'use server'
// ============================================================
// SHIKHO QA SYSTEM — Daily Quiz module: server actions (schema_141).
// Return { ok, error } objects, never throw (CLAUDE.md §14). Authorization is the
// database's (RLS + the SECURITY DEFINER functions); requireManager() is defence in
// depth and gives a clear message.
// ============================================================

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer, getSupabaseAdmin } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { quizCalendarSyncEnabled } from '@/lib/briefings/google-calendar'
import { cancelQuizCalendarEvents, createQuizCalendarEvents } from './calendar'
import type { CalendarTarget } from './calendar-groups'
import { validateBands, type BandInput } from './badges'
import { dhakaLocalToIso, type QuestionInput, type QuestionStatus, type QuizInput } from './types'
import { splitRefs, validateQuestion, validateQuiz } from './validation'

type Fail = { ok: false; error: string }

function friendly(error: { code?: string; message: string }): string {
  if (error.code === 'P0001') return error.message
  if (error.code === '42501') return 'You don\'t have permission to do that.'
  if (error.code === '23503') return 'This is used by a quiz, so it can\'t be deleted. Archive it instead.'
  return `Something went wrong: ${error.message}`
}

async function requireManager() {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'Please sign in again.' } as Fail
  const supabase = await getSupabaseServer()
  const { data } = await supabase.rpc('can_manage_quizzes')
  if (data !== true) return { ok: false, error: 'You don\'t have access to manage quizzes.' } as Fail
  return { user, supabase }
}

// ---------------- question bank ----------------

export async function saveQuestionAction(input: QuestionInput): Promise<{ ok: true; id: string } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const bad = validateQuestion(input)
  if (bad) return { ok: false, error: bad }
  const row = {
    question_text: input.questionText.trim(),
    options: input.options.map((o) => o.trim()),
    correct_index: input.correctIndex,
    explanation: input.explanation.trim() || null,
    language: input.language,
    topic: input.topic.trim() || null,
    status: input.status,
  }
  if (input.id) {
    const { error } = await g.supabase.from('quiz_questions').update(row).eq('id', input.id)
    if (error) return { ok: false, error: friendly(error) }
    await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.question_updated', table_name: 'quiz_questions', record_id: input.id, after_data: row }])
    revalidatePath('/quizzes/bank')
    return { ok: true, id: input.id }
  }
  const { data, error } = await g.supabase.from('quiz_questions').insert({ ...row, created_by: g.user.profile.id }).select('id').single()
  if (error || !data) return { ok: false, error: friendly(error ?? { message: 'no row returned' }) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.question_created', table_name: 'quiz_questions', record_id: data.id, after_data: row }])
  revalidatePath('/quizzes/bank')
  return { ok: true, id: data.id }
}

export async function setQuestionStatusAction(id: string, status: QuestionStatus): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { error } = await g.supabase.from('quiz_questions').update({ status }).eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: `quiz.question_${status}`, table_name: 'quiz_questions', record_id: id }])
  revalidatePath('/quizzes/bank')
  return { ok: true }
}

const MAX_BULK = 500

/** Bulk status change (approve / back to draft / archive) for the ticked questions. */
export async function setQuestionsStatusAction(ids: string[], status: QuestionStatus): Promise<{ ok: true; count: number } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const list = [...new Set(ids)].slice(0, MAX_BULK)
  if (list.length === 0) return { ok: false, error: 'Tick at least one question.' }
  const { data, error } = await g.supabase.from('quiz_questions').update({ status }).in('id', list).select('id')
  if (error) return { ok: false, error: friendly(error) }
  const done = (data ?? []).map((r) => r.id as string)
  await writeAuditLogs(done.map((id) => ({ actor_id: g.user.profile.id, action: `quiz.question_${status}`, table_name: 'quiz_questions', record_id: id, after_data: { bulk: true } })))
  revalidatePath('/quizzes/bank')
  return { ok: true, count: done.length }
}

/** Bulk delete. A question already used in a quiz can't be deleted (it is skipped and counted, not an error). */
export async function deleteQuestionsAction(ids: string[]): Promise<{ ok: true; deleted: number; kept: number } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const list = [...new Set(ids)].slice(0, MAX_BULK)
  if (list.length === 0) return { ok: false, error: 'Tick at least one question.' }
  let deleted = 0, kept = 0
  const gone: string[] = []
  for (const id of list) {
    const { error } = await g.supabase.from('quiz_questions').delete().eq('id', id)
    if (!error) { deleted++; gone.push(id) }
    else if (error.code === '23503') kept++
    else return { ok: false, error: friendly(error) }
  }
  await writeAuditLogs(gone.map((id) => ({ actor_id: g.user.profile.id, action: 'quiz.question_deleted', table_name: 'quiz_questions', record_id: id, after_data: { bulk: true } })))
  revalidatePath('/quizzes/bank')
  return { ok: true, deleted, kept }
}

export async function deleteQuestionAction(id: string): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { error } = await g.supabase.from('quiz_questions').delete().eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.question_deleted', table_name: 'quiz_questions', record_id: id }])
  revalidatePath('/quizzes/bank')
  return { ok: true }
}

// ---------------- quizzes ----------------

/** Pasted emails / employee IDs → agent ids. Returns what it couldn't match so nobody is silently dropped. */
async function resolveAgentRefs(raw: string): Promise<{ ids: string[]; unmatched: string[] }> {
  const refs = splitRefs(raw)
  if (refs.length === 0) return { ids: [], unmatched: [] }
  const admin = getSupabaseAdmin()
  const { data } = await admin.from('users').select('id, email, emp_id').eq('role', 'agent').or(
    `email.in.(${refs.map((r) => `"${r.replace(/"/g, '')}"`).join(',')}),emp_id.in.(${refs.map((r) => `"${r.replace(/"/g, '')}"`).join(',')})`
  )
  const found = new Map<string, string>()
  for (const u of data ?? []) {
    if (u.email) found.set(String(u.email).toLowerCase(), u.id)
    if (u.emp_id) found.set(String(u.emp_id).toLowerCase(), u.id)
  }
  const ids = new Set<string>()
  const unmatched: string[] = []
  for (const r of refs) {
    const id = found.get(r)
    if (id) ids.add(id)
    else unmatched.push(r)
  }
  return { ids: Array.from(ids), unmatched }
}

export async function saveQuizAction(input: QuizInput): Promise<{ ok: true; id: string } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const bad = validateQuiz(input)
  if (bad) return { ok: false, error: bad }

  const { ids: agentIds, unmatched } = await resolveAgentRefs(input.agentRefs)
  if (unmatched.length > 0) {
    return { ok: false, error: `These agents weren't found (check the email or employee ID): ${unmatched.slice(0, 8).join(', ')}${unmatched.length > 8 ? '…' : ''}` }
  }

  const row = {
    title: input.title.trim(),
    language: input.language,
    all_teams: input.allTeams,
    team_names: input.allTeams ? [] : input.teamNames,
    site_names: input.siteNames,
    team_leader_ids: input.teamLeaderIds,
    agent_ids: agentIds,
    include_ojt: input.includeOjt,
    window_start: dhakaLocalToIso(input.windowStart),
    window_end: dhakaLocalToIso(input.windowEnd),
    duration_seconds: input.durationMinutes * 60,
    question_count: input.questionCount,
  }

  let id = input.id
  if (id) {
    const { error } = await g.supabase.from('quizzes').update(row).eq('id', id)
    if (error) return { ok: false, error: friendly(error) }
    const { error: dErr } = await g.supabase.from('quiz_pool').delete().eq('quiz_id', id)
    if (dErr) return { ok: false, error: friendly(dErr) }
  } else {
    const { data, error } = await g.supabase.from('quizzes').insert({ ...row, created_by: g.user.profile.id, status: 'draft' }).select('id').single()
    if (error || !data) return { ok: false, error: friendly(error ?? { message: 'no row returned' }) }
    id = data.id as string
  }
  if (input.questionIds.length > 0) {
    const { error } = await g.supabase.from('quiz_pool').insert(input.questionIds.map((q) => ({ quiz_id: id!, question_id: q })))
    if (error) return { ok: false, error: friendly(error) }
  }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: input.id ? 'quiz.updated' : 'quiz.created', table_name: 'quizzes', record_id: id!, after_data: { ...row, pool: input.questionIds.length } }])
  revalidatePath('/quizzes')
  return { ok: true, id: id! }
}

export async function publishQuizAction(id: string): Promise<{ ok: true; audience: number; pool: number } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { data, error } = await g.supabase.rpc('publish_quiz', { p_quiz_id: id })
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.published', table_name: 'quizzes', record_id: id, after_data: data }])
  revalidatePath('/quizzes')

  // Calendar invites (off unless QUIZ_CALENDAR_SYNC_MODE=live). Targets are read now, with the manager's own
  // session; the Google calls run after the response so publishing never waits on them or fails because of them.
  if (quizCalendarSyncEnabled()) {
    try {
      const [{ data: targets }, { data: qz }] = await Promise.all([
        g.supabase.rpc('quiz_calendar_targets', { p_quiz_id: id }),
        g.supabase.from('quizzes').select('title, window_start, window_end, duration_seconds').eq('id', id).single(),
      ])
      if (qz && targets && targets.length > 0) {
        const quiz = { id, title: qz.title as string, windowStartIso: qz.window_start as string, windowEndIso: qz.window_end as string, durationMinutes: Math.round(Number(qz.duration_seconds) / 60) }
        const organizer = g.user.profile.email, actor = g.user.profile.id
        after(async () => {
          try { await createQuizCalendarEvents(quiz, organizer, actor, targets as CalendarTarget[]) }
          catch (err) { console.error('quiz calendar sync failed', err instanceof Error ? err.message : err) }
        })
      }
    } catch (err) { console.error('quiz calendar prep failed', err instanceof Error ? err.message : err) }
  }
  return { ok: true, audience: data.audience, pool: data.pool }
}

/** Move a published quiz's closing time later (schema_153). Minutes count from the later of now and the current closing time. */
export async function extendQuizAction(id: string, to: { minutes: number } | { until: string }, reason: string): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  let end: string | null
  if ('minutes' in to) {
    const { data, error } = await g.supabase.from('quizzes').select('window_end').eq('id', id).single()
    if (error) return { ok: false, error: friendly(error) }
    end = new Date(Math.max(Date.now(), new Date(data.window_end).getTime()) + to.minutes * 60_000).toISOString()
  } else {
    end = dhakaLocalToIso(to.until)
  }
  if (!end) return { ok: false, error: 'Pick a valid closing time.' }
  const { error } = await g.supabase.rpc('extend_quiz_window', { p_quiz_id: id, p_new_end: end, p_reason: reason })
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/quizzes')
  return { ok: true }
}

export async function unpublishQuizAction(id: string): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { error } = await g.supabase.rpc('unpublish_quiz', { p_quiz_id: id })
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.unpublished', table_name: 'quizzes', record_id: id }])
  revalidatePath('/quizzes')
  const actor = g.user.profile.id
  after(async () => {
    try { await cancelQuizCalendarEvents(id, actor) } catch (err) { console.error('quiz calendar cancel failed', err instanceof Error ? err.message : err) }
  })
  return { ok: true }
}

export async function cancelQuizAction(id: string): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { error } = await g.supabase.rpc('cancel_quiz', { p_quiz_id: id })
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.cancelled', table_name: 'quizzes', record_id: id }])
  revalidatePath('/quizzes')
  const actor = g.user.profile.id
  after(async () => {
    try { await cancelQuizCalendarEvents(id, actor) } catch (err) { console.error('quiz calendar cancel failed', err instanceof Error ? err.message : err) }
  })
  return { ok: true }
}

export async function deleteQuizDraftAction(id: string): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const { error } = await g.supabase.from('quizzes').delete().eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.draft_deleted', table_name: 'quizzes', record_id: id }])
  revalidatePath('/quizzes')
  return { ok: true }
}

export async function setQuizManagerAction(userId: string, on: boolean): Promise<{ ok: true } | Fail> {
  const user = await getAuthUser()
  if (!user || !['super_admin', 'qa_manager'].includes(user.role)) return { ok: false, error: 'Only a Super Admin or Deputy Manager can change who manages quizzes.' }
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('set_quiz_manager', { p_user_id: userId, p_on: on })
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: user.profile.id, action: on ? 'quiz.manager_granted' : 'quiz.manager_revoked', table_name: 'users', record_id: userId }])
  revalidatePath('/quizzes')
  return { ok: true }
}

export async function saveBadgeBandsAction(bands: BandInput[]): Promise<{ ok: true } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const user = g.user
  const problem = validateBands(bands)
  if (problem) return { ok: false, error: problem }
  const { error } = await g.supabase.rpc('set_quiz_badge_bands', {
    p_bands: bands.map((b) => ({ min_percent: b.minPercent, label: b.label.trim(), color: b.color, show_on_leaderboard: b.showOnLeaderboard })),
  })
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.badges_changed', table_name: 'quiz_badge_bands', record_id: null, after_data: { bands } }])
  revalidatePath('/quizzes/badges')
  revalidatePath('/leaderboard')
  return { ok: true }
}

// ---------------- agent side ----------------

export async function startQuizAction(quizId: string): Promise<{ ok: true; attemptId: string } | Fail> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('start_quiz_attempt', { p_quiz_id: quizId })
  if (error) return { ok: false, error: friendly(error) }
  return { ok: true, attemptId: data as string }
}

export async function saveAnswerAction(attemptId: string, questionId: string, displayIndex: number): Promise<{ ok: true } | Fail> {
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('save_quiz_answer', { p_attempt_id: attemptId, p_question_id: questionId, p_display_index: displayIndex })
  if (error) return { ok: false, error: friendly(error) }
  return { ok: true }
}

export async function submitQuizAction(attemptId: string): Promise<{ ok: true } | Fail> {
  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('submit_quiz_attempt', { p_attempt_id: attemptId })
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/my-quizzes')
  return { ok: true }
}

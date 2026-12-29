'use server'
// ============================================================
// Quiz module — Source Library server actions (schema_143). { ok, error } results, never throw.
// ============================================================

import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { generateWithGemini } from './gemini'
import {
  buildDigestText, MAX_GENERATE, MAX_GUIDE_CHARS, MAX_SOURCE_CHARS, MIN_GENERATE, parseQuestionJson, parseTags, prepareQuestions, tidyText,
  type RawQuestion, type SourceKind, type SourceStatus,
} from './sources'
import { loadAskedQuestions, loadMistakeDigest, loadQuestionGuide } from './sources.service'
import type { QuizLanguage } from './types'

type Fail = { ok: false; error: string }

function friendly(error: { code?: string; message: string }): string {
  if (error.code === 'P0001') return error.message
  if (error.code === '42501') return 'You don\'t have permission to do that.'
  if (error.code === '23503') return 'Questions were made from this source, so it can\'t be deleted. Archive it instead.'
  return `Something went wrong: ${error.message}`
}

async function manager() {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'Please sign in again.' } as Fail
  const supabase = await getSupabaseServer()
  const { data } = await supabase.rpc('can_manage_quizzes')
  if (data !== true) return { ok: false, error: 'You don\'t have access to manage quizzes.' } as Fail
  return { user, supabase }
}

export async function createTextSourceAction(input: { title: string; text: string; topic: string; tags: string }): Promise<{ ok: true; id: string } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const title = input.title.trim()
  const body = tidyText(input.text)
  if (title.length < 2) return { ok: false, error: 'Give the source a title.' }
  if (body.length < 100) return { ok: false, error: 'Paste at least a few sentences (100 characters).' }
  if (body.length > MAX_SOURCE_CHARS) return { ok: false, error: `That is too long (${MAX_SOURCE_CHARS.toLocaleString()} characters max). Split it into two sources.` }
  const { data, error } = await g.supabase.from('quiz_sources').insert({
    title, kind: 'text', topic: input.topic.trim() || null, tags: parseTags(input.tags), body_text: body, created_by: g.user.profile.id,
  }).select('id').single()
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.source_created', table_name: 'quiz_sources', record_id: data.id }])
  revalidatePath('/quizzes/sources')
  return { ok: true, id: data.id }
}

export async function createMistakeSourceAction(days: number, team: string | null, title: string): Promise<{ ok: true; id: string } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  let rows
  try { rows = await loadMistakeDigest(days, team) } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Could not build the digest.' } }
  if (rows.length === 0) return { ok: false, error: 'No failed parameters in that period — nothing to build a source from.' }
  const body = buildDigestText(rows, days, team)
  const { data, error } = await g.supabase.from('quiz_sources').insert({
    title: title.trim() || `Top mistakes — last ${days} day${days === 1 ? '' : 's'}`, kind: 'mistakes', topic: 'Common mistakes',
    tags: ['mistakes'], body_text: body, created_by: g.user.profile.id,
  }).select('id').single()
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.source_created', table_name: 'quiz_sources', record_id: data.id, after_data: { kind: 'mistakes', days, team } }])
  revalidatePath('/quizzes/sources')
  return { ok: true, id: data.id }
}

export async function updateSourceAction(id: string, input: { title: string; text: string; topic: string; tags: string; validUntil: string }): Promise<{ ok: true } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const body = tidyText(input.text)
  if (input.title.trim().length < 2) return { ok: false, error: 'Give the source a title.' }
  if (body.length > MAX_SOURCE_CHARS) return { ok: false, error: 'The text is too long.' }
  if (input.validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil)) return { ok: false, error: 'Valid-until must be a date.' }
  const { error } = await g.supabase.from('quiz_sources').update({
    title: input.title.trim(), body_text: body, topic: input.topic.trim() || null, tags: parseTags(input.tags), valid_until: input.validUntil || null,
  }).eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath(`/quizzes/sources/${id}`)
  return { ok: true }
}

export async function setSourceStatusAction(id: string, status: SourceStatus): Promise<{ ok: true } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const patch: Record<string, unknown> = { status }
  if (status === 'active') {
    // Re-activating an expired source needs a future (or no) valid-until date.
    const { data: s } = await g.supabase.from('quiz_sources').select('valid_until').eq('id', id).maybeSingle()
    const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10)
    if (s?.valid_until && s.valid_until < today) return { ok: false, error: 'This source\'s valid-until date has passed. Change the date first.' }
  }
  const { error } = await g.supabase.from('quiz_sources').update(patch).eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: `quiz.source_${status}`, table_name: 'quiz_sources', record_id: id }])
  revalidatePath('/quizzes/sources'); revalidatePath(`/quizzes/sources/${id}`)
  return { ok: true }
}

export async function deleteSourceAction(id: string): Promise<{ ok: true } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const { data: s } = await g.supabase.from('quiz_sources').select('status, original_path').eq('id', id).maybeSingle()
  if (!s) return { ok: false, error: 'Source not found.' }
  if (s.status !== 'draft') return { ok: false, error: 'Only a draft source can be deleted — archive this one instead.' }
  const { error } = await g.supabase.from('quiz_sources').delete().eq('id', id)
  if (error) return { ok: false, error: friendly(error) }
  if (s.original_path) {
    const { getSupabaseAdmin } = await import('@/lib/supabase/server')
    await getSupabaseAdmin().storage.from('quiz-sources').remove([s.original_path])
  }
  revalidatePath('/quizzes/sources')
  return { ok: true }
}

async function saveDrafts(g: Exclude<Awaited<ReturnType<typeof manager>>, Fail>, sourceId: string, items: RawQuestion[], language: QuizLanguage) {
  const { data: src } = await g.supabase.from('quiz_sources').select('title, topic, status').eq('id', sourceId).maybeSingle()
  if (!src) return { ok: false, error: 'Source not found.' } as Fail
  if (src.status === 'archived') return { ok: false, error: 'This source is archived. Re-activate it first.' } as Fail
  const { data: ex } = await g.supabase.from('quiz_questions').select('question_text').limit(20000)
  const existing = new Set((ex ?? []).map((q) => String(q.question_text).trim().toLowerCase()))
  const { valid, skipped } = prepareQuestions(items, language, src.topic ?? src.title, existing)
  if (valid.length === 0) return { ok: false, error: `None of the ${items.length} questions were usable (wrong format or already in the bank).` } as Fail
  const { error } = await g.supabase.from('quiz_questions').insert(valid.map((q) => ({
    question_text: q.questionText, options: q.options, correct_index: q.correctIndex, explanation: q.explanation || null,
    language: q.language, topic: q.topic || null, source_id: sourceId, source_ref: src.title.slice(0, 300), status: 'draft', created_by: g.user.profile.id,
  })))
  if (error) return { ok: false, error: friendly(error) } as Fail
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.questions_generated', table_name: 'quiz_sources', record_id: sourceId, after_data: { added: valid.length, skipped } }])
  revalidatePath(`/quizzes/sources/${sourceId}`); revalidatePath('/quizzes/bank')
  return { ok: true, added: valid.length, skipped } as const
}

export async function generateWithGeminiAction(sourceId: string, count: number, language: QuizLanguage): Promise<{ ok: true; added: number; skipped: number } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  if (!Number.isInteger(count) || count < MIN_GENERATE || count > MAX_GENERATE) return { ok: false, error: `Ask for ${MIN_GENERATE} to ${MAX_GENERATE} questions at a time.` }
  const { data: src } = await g.supabase.from('quiz_sources').select('title, body_text, kind, status').eq('id', sourceId).maybeSingle()
  if (!src) return { ok: false, error: 'Source not found.' }
  if (src.status !== 'active') return { ok: false, error: 'Approve the source first — questions are only made from a reviewed, active source.' }
  let extras
  try { extras = { title: src.title as string, guide: (await loadQuestionGuide()).body, asked: await loadAskedQuestions(sourceId) } } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Could not load the writing guide.' } }
  const r = await generateWithGemini(src.body_text, count, language, src.kind as SourceKind, extras)
  if (!r.ok) return r
  return saveDrafts(g, sourceId, r.items, language)
}

export async function importQuestionsJsonAction(sourceId: string, raw: string, language: QuizLanguage): Promise<{ ok: true; added: number; skipped: number } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const parsed = parseQuestionJson(raw)
  if ('error' in parsed) return { ok: false, error: parsed.error }
  if (parsed.items.length > 60) return { ok: false, error: 'Import at most 60 questions at a time.' }
  return saveDrafts(g, sourceId, parsed.items, language)
}

export async function saveQuestionGuideAction(body: string): Promise<{ ok: true } | Fail> {
  const g = await manager()
  if ('ok' in g) return g
  const text = body.replace(/\r\n?/g, '\n').trim()
  if (text.length > MAX_GUIDE_CHARS) return { ok: false, error: `Keep the guide under ${MAX_GUIDE_CHARS.toLocaleString()} characters.` }
  const { data, error } = await g.supabase.from('quiz_question_guides').insert({ body: text, created_by: g.user.profile.id }).select('id').single()
  if (error) return { ok: false, error: friendly(error) }
  await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.guide_saved', table_name: 'quiz_question_guides', record_id: data.id }])
  revalidatePath('/quizzes/sources/guide')
  return { ok: true }
}

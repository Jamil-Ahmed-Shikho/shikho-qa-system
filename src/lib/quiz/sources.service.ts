import { getSupabaseServer } from '@/lib/supabase/server'
import type { MistakeRow, QuizSource } from './sources'

const COLS = 'id, title, kind, topic, tags, body_text, original_name, status, archived_reason, valid_until, created_at, reviewed_at'

export interface SourceListRow extends Omit<QuizSource, 'body_text'> { questionCount: number }

export async function loadSources(): Promise<SourceListRow[]> {
  const supabase = await getSupabaseServer()
  // Archive anything past its valid-until date first, so the list is always current.
  const { error: expErr } = await supabase.rpc('expire_quiz_sources')
  if (expErr) console.error('expire_quiz_sources failed', expErr.message)
  const { data, error } = await supabase
    .from('quiz_sources')
    .select('id, title, kind, topic, tags, original_name, status, archived_reason, valid_until, created_at, reviewed_at')
    .order('created_at', { ascending: false }).limit(500)
  if (error) throw new Error(`Could not load sources: ${error.message}`)
  const rows = data ?? []
  const counts = new Map<string, number>()
  if (rows.length) {
    const { data: qs, error: qErr } = await supabase.from('quiz_questions').select('source_id').in('source_id', rows.map((r) => r.id)).limit(20000)
    if (qErr) throw new Error(`Could not count source questions: ${qErr.message}`)
    for (const q of qs ?? []) counts.set(q.source_id as string, (counts.get(q.source_id as string) ?? 0) + 1)
  }
  return rows.map((r) => ({ ...(r as Omit<QuizSource, 'body_text'>), questionCount: counts.get(r.id) ?? 0 }))
}

export async function loadSource(id: string): Promise<QuizSource | null> {
  const supabase = await getSupabaseServer()
  await supabase.rpc('expire_quiz_sources')
  const { data, error } = await supabase.from('quiz_sources').select(COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(`Could not load the source: ${error.message}`)
  return (data as QuizSource | null) ?? null
}

export async function loadSourceQuestions(id: string): Promise<{ id: string; question_text: string; status: string }[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('quiz_questions').select('id, question_text, status').eq('source_id', id).order('created_at', { ascending: false }).limit(300)
  if (error) throw new Error(`Could not load the source's questions: ${error.message}`)
  return data ?? []
}

export async function loadMistakeDigest(days: number, team: string | null): Promise<MistakeRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_mistake_digest', { p_days: days, p_team: team })
  if (error) throw new Error(`Could not build the mistake digest: ${error.message}`)
  return (data ?? []) as MistakeRow[]
}

export async function loadQuestionGuide(): Promise<{ body: string; savedAt: string | null }> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('quiz_question_guides').select('body, created_at').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(`Could not load the writing guide: ${error.message}`)
  return { body: data?.body ?? '', savedAt: data?.created_at ?? null }
}

/** Questions already made from a source, newest first, so generation doesn't ask them again. */
export async function loadAskedQuestions(sourceId: string): Promise<string[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.from('quiz_questions').select('question_text').eq('source_id', sourceId).order('created_at', { ascending: false }).limit(150)
  if (error) throw new Error(`Could not load existing questions: ${error.message}`)
  return (data ?? []).map((q) => String(q.question_text))
}

import 'server-only'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import type { QuizReport } from './report'

export async function loadDayReport(date: string): Promise<QuizReport | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_day_report', { p_date: date })
  if (error) throw new Error(`Could not build the report: ${error.message}`)
  return (data as QuizReport | null) ?? null
}

/** The Dhaka date a quiz starts on, or null if the viewer can't see it. */
export async function loadQuizDay(quizId: string): Promise<string | null> {
  const supabase = await getSupabaseServer()
  const { data } = await supabase.from('quizzes').select('window_start').eq('id', quizId).maybeSingle()
  return data ? new Date(data.window_start as string).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) : null
}

// Service-role read of audit_log (its own RLS is admin-only); only called from a page already gated to quiz managers.
// quizIds catches reports sent per quiz before reports became per day.
export async function loadDaySendLog(date: string, quizIds: string[]): Promise<{ sentAt: string; mode: string; to: string[]; cc: string[] }[]> {
  const { data, error } = await getSupabaseAdmin().from('audit_log').select('created_at, after_data, record_id')
    .eq('table_name', 'quizzes').eq('action', 'quiz.report_sent').order('created_at', { ascending: false }).limit(200)
  if (error) { console.error('quiz report log failed', error.message); return [] }
  return (data ?? []).flatMap((r) => {
    const a = (r.after_data ?? {}) as { mode?: string; date?: string; to?: string[]; cc?: string[] }
    if (a.date !== date && !quizIds.includes(r.record_id as string)) return []
    return [{ sentAt: r.created_at as string, mode: a.mode ?? '', to: a.to ?? [], cc: a.cc ?? [] }]
  }).slice(0, 10)
}

export async function loadPeriodReport(period: string): Promise<import('./period-report').PeriodReport | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_range_report', { p_period: period })
  if (error) throw new Error(`Could not build the report: ${error.message}`)
  return (data as import('./period-report').PeriodReport | null) ?? null
}

export async function loadPeriodSendLog(): Promise<{ sentAt: string; mode: string; period: string; to: string[]; cc: string[] }[]> {
  const { data, error } = await getSupabaseAdmin().from('audit_log').select('created_at, after_data')
    .eq('action', 'quiz.period_report_sent').order('created_at', { ascending: false }).limit(10)
  if (error) { console.error('quiz period log failed', error.message); return [] }
  return (data ?? []).map((r) => {
    const a = (r.after_data ?? {}) as { mode?: string; period?: string; to?: string[]; cc?: string[] }
    return { sentAt: r.created_at as string, mode: a.mode ?? '', period: a.period ?? '', to: a.to ?? [], cc: a.cc ?? [] }
  })
}

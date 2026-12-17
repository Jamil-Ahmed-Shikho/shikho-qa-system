import 'server-only'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import type { QuizReport } from './report'

export async function loadQuizReport(quizId: string): Promise<QuizReport | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_report', { p_quiz_id: quizId })
  if (error) throw new Error(`Could not build the report: ${error.message}`)
  return (data as QuizReport | null) ?? null
}

// Service-role read of audit_log (its own RLS is admin-only); only called from a page already gated to quiz managers.
export async function loadQuizReportSendLog(quizId: string): Promise<{ sentAt: string; mode: string; to: string[]; cc: string[] }[]> {
  const { data, error } = await getSupabaseAdmin().from('audit_log').select('created_at, after_data')
    .eq('table_name', 'quizzes').eq('record_id', quizId).eq('action', 'quiz.report_sent').order('created_at', { ascending: false }).limit(10)
  if (error) { console.error('quiz report log failed', error.message); return [] }
  return (data ?? []).map((r) => {
    const a = (r.after_data ?? {}) as { mode?: string; to?: string[]; cc?: string[] }
    return { sentAt: r.created_at as string, mode: a.mode ?? '', to: a.to ?? [], cc: a.cc ?? [] }
  })
}

export async function loadPeriodReport(period: string): Promise<import('./period-report').PeriodReport | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_period_report', { p_period: period })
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

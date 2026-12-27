import { previousSalesWeekStartDate, salesWeekStartDate } from '@/lib/dates/sales-week'
import { getSupabaseServer } from '@/lib/supabase/server'
import type { WrongAnswer } from './agents'
import type { DayData } from './day'
import type { TrendRow } from './trend'

/** Null when this person has no access. Scope (own team / chain / everyone) is decided in the database. */
export async function loadTrendRows(from: string, to: string): Promise<TrendRow[] | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_trend_rows', { p_from: from, p_to: to })
  if (error) throw new Error(`Could not load the quiz trend: ${error.message}`)
  return (data as TrendRow[] | null) ?? null
}

export async function loadWrongAnswers(from: string, to: string, filter: { agentId?: string; tlId?: string } = {}): Promise<WrongAnswer[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_wrong_answers', { p_from: from, p_to: to, p_agent: filter.agentId ?? null, p_tl: filter.tlId ?? null })
  if (error) throw new Error(`Could not load the wrong answers: ${error.message}`)
  return (data as WrongAnswer[] | null) ?? []
}

/** Last sales week plus this one so far. */
export function twoWeekRange(now: Date = new Date()): { from: string; to: string; thisWeekStart: string } {
  return {
    from: previousSalesWeekStartDate(now),
    to: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(now),
    thisWeekStart: salesWeekStartDate(now),
  }
}

export async function loadDayAttendance(date: string): Promise<DayData | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_day_attendance', { p_date: date })
  if (error) throw new Error(`Could not load the day's attendance: ${error.message}`)
  return (data as DayData | null) ?? null
}

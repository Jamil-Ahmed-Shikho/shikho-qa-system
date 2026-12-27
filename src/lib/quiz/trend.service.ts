import { getSupabaseServer } from '@/lib/supabase/server'
import type { TrendRow } from './trend'

/** Null when this person has no access. Scope (own team / chain / everyone) is decided in the database. */
export async function loadTrendRows(from: string, to: string): Promise<TrendRow[] | null> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('quiz_trend_rows', { p_from: from, p_to: to })
  if (error) throw new Error(`Could not load the quiz trend: ${error.message}`)
  return (data as TrendRow[] | null) ?? null
}

import 'server-only'
// ============================================================
// Weekly quiz schedules (schema_152): create the coming days' quizzes, then send their calendar
// invites. Used by the nightly cron and by the Save button on /quizzes/schedules.
// ============================================================

import { quizCalendarSyncEnabled } from '@/lib/briefings/google-calendar'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { cancelQuizCalendarEvents, createQuizCalendarEvents } from './calendar'
import type { CalendarTarget } from './calendar-groups'
import type { ScheduleProblem } from './schedule-types'

export interface Generation {
  created: { id: string; invites: boolean }[]
  problems: ScheduleProblem[]
  cancelled: string[]
}

export async function generateScheduledQuizzes(): Promise<Generation> {
  const { data, error } = await getSupabaseAdmin().rpc('generate_scheduled_quizzes', { p_days: 7 })
  if (error) throw new Error(`Could not create the scheduled quizzes: ${error.message}`)
  return data as Generation
}

/** Calendar work for a generation. Slow (one Google call per Team Lead group), never throws. */
export async function syncScheduleCalendar(g: Generation): Promise<void> {
  const admin = getSupabaseAdmin()
  for (const id of g.cancelled) {
    try {
      const { data } = await admin.from('quizzes').select('published_by').eq('id', id).single()
      if (data?.published_by) await cancelQuizCalendarEvents(id, data.published_by as string)
    } catch (err) { console.error('schedule calendar cancel failed', err instanceof Error ? err.message : err) }
  }
  if (!quizCalendarSyncEnabled()) return
  for (const c of g.created) {
    if (!c.invites) continue
    try {
      const { data: q } = await admin.from('quizzes').select('title, window_start, window_end, duration_seconds, published_by').eq('id', c.id).single()
      if (!q?.published_by) continue
      const [{ data: who }, { data: targets }] = await Promise.all([
        admin.from('users').select('email').eq('id', q.published_by as string).single(),
        admin.rpc('quiz_calendar_targets_system', { p_quiz_id: c.id }),
      ])
      if (!who?.email || !targets?.length) continue
      await createQuizCalendarEvents(
        { id: c.id, title: q.title as string, windowStartIso: q.window_start as string, windowEndIso: q.window_end as string, durationMinutes: Math.round(Number(q.duration_seconds) / 60) },
        who.email as string, q.published_by as string, targets as CalendarTarget[]
      )
    } catch (err) { console.error('schedule calendar sync failed', err instanceof Error ? err.message : err) }
  }
}

/** Remove a schedule's published quizzes that haven't opened yet (and their invites), so they can be rebuilt. */
export async function removeUpcomingScheduleQuizzes(scheduleId: string, actorId: string): Promise<number> {
  const admin = getSupabaseAdmin()
  const { data, error } = await admin.from('quizzes').select('id').eq('schedule_id', scheduleId).eq('status', 'published').gt('window_start', new Date().toISOString())
  if (error) throw new Error(error.message)
  for (const q of data ?? []) {
    await cancelQuizCalendarEvents(q.id as string, actorId)
    const { error: dErr } = await admin.from('quizzes').delete().eq('id', q.id as string).gt('window_start', new Date().toISOString())
    if (dErr) throw new Error(dErr.message)
  }
  return data?.length ?? 0
}

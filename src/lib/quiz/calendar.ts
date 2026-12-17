import 'server-only'
// ============================================================
// Daily Quiz — Google Calendar invites (schema_146). One plain event per Team Lead's group
// (Google caps guests per event at ~200, so a big team is split), created as the person who
// published the quiz, covering the quiz window. No Meet link. Best-effort: a failure is logged to
// audit_log (quiz.calendar_failed) and never blocks publishing. QUIZ_CALENDAR_SYNC_MODE=live to enable.
// ============================================================

import { createPlainCalendarEvent, deleteCalendarEvent } from '@/lib/briefings/google-calendar'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { buildGroups, type CalendarQuiz, type CalendarTarget } from './calendar-groups'
import { writeAuditLogs } from '@/lib/users/audit-log'

export async function createQuizCalendarEvents(quiz: CalendarQuiz, organizerEmail: string, organizerId: string, targets: CalendarTarget[]): Promise<void> {
  const admin = getSupabaseAdmin()
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  const description =
    `Daily quiz — ${quiz.title}.\n\n${base ? `Take the quiz: ${base}/my-quizzes/quiz/${quiz.id}\n(You'll be asked to sign in first if you aren't already.)\n\n` : ''}Start any time between the start and end of this block. ` +
    `You get ${quiz.durationMinutes} minutes once you press Start, and one attempt only.`
  const { data: existing } = await admin.from('quiz_calendar_events').select('group_key').eq('quiz_id', quiz.id)
  const done = new Set((existing ?? []).map((r) => r.group_key as string))
  let created = 0, failed = 0, guests = 0
  for (const g of buildGroups(targets, organizerEmail)) {
    if (done.has(g.key) || g.attendees.length === 0) continue
    try {
      const eventId = await createPlainCalendarEvent({ organizerEmail, summary: `Daily Quiz — ${quiz.title}`, description, startIso: quiz.windowStartIso, endIso: quiz.windowEndIso, attendees: g.attendees })
      const { error } = await admin.from('quiz_calendar_events').insert({ quiz_id: quiz.id, group_key: g.key, google_event_id: eventId, organizer_email: organizerEmail, attendee_count: g.attendees.length })
      if (error) throw new Error(error.message)
      created++; guests += g.attendees.length
    } catch (err) {
      failed++
      console.error('quiz calendar event failed', err instanceof Error ? err.message : err)
    }
  }
  await writeAuditLogs([{ actor_id: organizerId, action: failed ? 'quiz.calendar_failed' : 'quiz.calendar_synced', table_name: 'quizzes', record_id: quiz.id, after_data: { created, failed, guests } }])
}

export async function cancelQuizCalendarEvents(quizId: string, actorId: string): Promise<void> {
  const admin = getSupabaseAdmin()
  const { data } = await admin.from('quiz_calendar_events').select('group_key, google_event_id, organizer_email').eq('quiz_id', quizId)
  let removed = 0, failed = 0
  for (const e of data ?? []) {
    try {
      await deleteCalendarEvent(e.organizer_email as string, e.google_event_id as string)
      await admin.from('quiz_calendar_events').delete().eq('quiz_id', quizId).eq('group_key', e.group_key as string)
      removed++
    } catch (err) { failed++; console.error('quiz calendar delete failed', err instanceof Error ? err.message : err) }
  }
  if (removed || failed) await writeAuditLogs([{ actor_id: actorId, action: failed ? 'quiz.calendar_cancel_failed' : 'quiz.calendar_cancelled', table_name: 'quizzes', record_id: quizId, after_data: { removed, failed } }])
}

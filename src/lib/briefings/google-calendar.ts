// ============================================================
// SHIKHO QA SYSTEM — Google Calendar sync for coaching sessions (Briefings)
// Server-only. Uses a Google Cloud service account with domain-wide
// delegation (granted by Shikho IT, Dec 2026) to create/patch/cancel a
// Calendar event AS the actual Sales Coach who scheduled the session —
// never a separate "bot" identity — so it shows correctly as their own
// event. Scope is calendar.events.owned: narrower than the plain
// calendar.events originally requested — IT granted the tighter one, and
// it's sufficient, since this module only ever reads/writes events it
// created itself (an event id we store on the briefing row).
//
// Safe by default: BRIEFING_CALENDAR_SYNC_MODE = off (unset, or anything
// else) does nothing at all — no network call. = live performs real
// calendar operations against real people's calendars. There is no "test"
// mode the way email has one: an email can be redirected to a safe test
// inbox, but a calendar invite via impersonation is inherently tied to
// the real conductor's real calendar — there's nothing to redirect it to.
//
// Every exported function here is best-effort from the CALLER's point of
// view: it either does the real thing or throws. Callers (actions.ts) are
// the ones responsible for catching and logging a failure to audit_log —
// same split as the email-sending path (briefing.email_failed) — because
// a calendar sync failure must never block or undo the scheduling action
// itself, which has already been saved.
// ============================================================

import { google } from 'googleapis'

const SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned'

export function calendarSyncEnabled(): boolean {
  return process.env.BRIEFING_CALENDAR_SYNC_MODE === 'live'
}

function getServiceAccountKey(): { client_email: string; private_key: string } {
  const b64 = process.env.GOOGLE_CALENDAR_SERVICE_ACCOUNT_B64
  if (!b64) throw new Error('GOOGLE_CALENDAR_SERVICE_ACCOUNT_B64 is not set.')
  const json = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as {
    client_email: string
    private_key: string
  }
  if (!json.client_email || !json.private_key) {
    throw new Error('Google Calendar service account key is missing client_email/private_key.')
  }
  return json
}

function authAs(subjectEmail: string) {
  const key = getServiceAccountKey()
  return new google.auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: [SCOPE],
    subject: subjectEmail,
  })
}

async function calendarClient(subjectEmail: string) {
  const auth = authAs(subjectEmail)
  await auth.authorize()
  return google.calendar({ version: 'v3', auth })
}

export interface CoachingEventInput {
  conductorEmail: string
  conductorName: string
  agentEmail: string
  agentName: string
  teamLeaderEmail: string | null
  scheduledAtIso: string
  durationMinutes: number
}

export interface CoachingEventResult {
  eventId: string
  meetLink: string | null
}

/** Creates the event as the conductor, with a Meet link and the agent/TL as attendees. */
export async function createCoachingCalendarEvent(input: CoachingEventInput): Promise<CoachingEventResult> {
  const calendar = await calendarClient(input.conductorEmail)
  const start = new Date(input.scheduledAtIso)
  const end = new Date(start.getTime() + input.durationMinutes * 60000)

  const attendees = [{ email: input.agentEmail }]
  if (input.teamLeaderEmail) attendees.push({ email: input.teamLeaderEmail })

  const res = await calendar.events.insert({
    calendarId: 'primary',
    conferenceDataVersion: 1,
    requestBody: {
      summary: `Coaching session — ${input.agentName}`,
      description:
        `Coaching session between ${input.conductorName} and ${input.agentName}, ` +
        'scheduled via the Shikho Sales Excellence Portal.',
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      attendees,
      conferenceData: {
        createRequest: {
          requestId: `briefing-${start.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
    },
  })

  const eventId = res.data.id
  if (!eventId) throw new Error('Calendar API did not return an event id.')
  return { eventId, meetLink: res.data.hangoutLink ?? null }
}

/** Moves an existing event to a new time. Throws (incl. on a 404 — the event is gone,
 *  e.g. deleted outside this system) so the caller can decide whether to recreate it. */
export async function patchCoachingCalendarEventTime(
  conductorEmail: string,
  eventId: string,
  scheduledAtIso: string,
  durationMinutes: number
): Promise<void> {
  const calendar = await calendarClient(conductorEmail)
  const start = new Date(scheduledAtIso)
  const end = new Date(start.getTime() + durationMinutes * 60000)
  await calendar.events.patch({
    calendarId: 'primary',
    eventId,
    requestBody: {
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
    },
  })
}

/** Deletes the event. A 404/410 (already gone — e.g. removed by hand) counts as success,
 *  since the end state ("no live event") is exactly what a cancel wants. */
export async function cancelCoachingCalendarEvent(conductorEmail: string, eventId: string): Promise<void> {
  const calendar = await calendarClient(conductorEmail)
  try {
    await calendar.events.delete({ calendarId: 'primary', eventId })
  } catch (err) {
    const status = (err as { code?: number; response?: { status?: number } })?.code
      ?? (err as { response?: { status?: number } })?.response?.status
    if (status === 404 || status === 410) return
    throw err
  }
}

// ---------------- Daily Quiz invites (plain events: no Meet link) ----------------

/** Quiz calendar invites have their OWN switch: QUIZ_CALENDAR_SYNC_MODE=live (unset = nothing happens). */
export function quizCalendarSyncEnabled(): boolean {
  return process.env.QUIZ_CALENDAR_SYNC_MODE === 'live'
}

export interface PlainEventInput {
  organizerEmail: string
  summary: string
  description: string
  startIso: string
  endIso: string
  attendees: string[]
}

/** Creates a plain event (no conference) as the organizer; guests can't see each other or edit it. */
export async function createPlainCalendarEvent(input: PlainEventInput): Promise<string> {
  const calendar = await calendarClient(input.organizerEmail)
  const res = await calendar.events.insert({
    calendarId: 'primary',
    sendUpdates: 'all',
    requestBody: {
      summary: input.summary,
      description: input.description,
      start: { dateTime: new Date(input.startIso).toISOString() },
      end: { dateTime: new Date(input.endIso).toISOString() },
      attendees: input.attendees.map((email) => ({ email })),
      guestsCanSeeOtherGuests: false,
      guestsCanInviteOthers: false,
      guestsCanModify: false,
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
    },
  })
  if (!res.data.id) throw new Error('Calendar API did not return an event id.')
  return res.data.id
}

/** Deletes any event we created (404/410 = already gone = success), notifying guests. */
export async function deleteCalendarEvent(organizerEmail: string, eventId: string): Promise<void> {
  const calendar = await calendarClient(organizerEmail)
  try {
    await calendar.events.delete({ calendarId: 'primary', eventId, sendUpdates: 'all' })
  } catch (err) {
    const status = (err as { code?: number; response?: { status?: number } })?.code
      ?? (err as { response?: { status?: number } })?.response?.status
    if (status === 404 || status === 410) return
    throw err
  }
}

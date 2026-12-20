// Call Library reads (server only).
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { getCallById, getLeadSummary } from '@/lib/crm/client'
import { findCallOwner } from '@/lib/audits/agent-matching'
import { crmTimestamp } from '@/lib/crm/time.mjs'
import { pickNewestMappings, type MappingRow } from '@/lib/audits/rubric-mapping'
import { isRecordingFilename } from '@/lib/crm/recording'
import { inspectRecording } from './audio'
import { classFromCode, daysLeft, isAudibleParameter, mergeCourses, type CourseOption, LIBRARY_CHANNELS } from './rules'

export interface LibraryClip {
  id: string
  agent_id: string
  agent_name: string
  team_name: string
  call_started_at: string
  start_seconds: number
  end_seconds: number
  class_label: string | null
  course_label: string | null
  note: string
  added_by: string
  added_by_name: string
  created_at: string
  parameters: string[]
  listened: boolean
  mine_heard: number
}

export async function loadClips(): Promise<LibraryClip[]> {
  const supabase = await getSupabaseServer()
  const all: LibraryClip[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc('library_list').range(from, from + 999)
    if (error) throw new Error(`Could not load the Call Library: ${error.message}`)
    all.push(...((data ?? []) as unknown as LibraryClip[]))
    if (!data || data.length < 1000) return all
  }
}

export interface ParameterOption { id: string; name: string; category: string }

/** The parameters of the scorecard each library channel is audited on. */
export async function loadChannelParameters(): Promise<Record<string, { rubricId: string; parameters: ParameterOption[] }>> {
  const db = getSupabaseAdmin()
  const { data, error } = await db
    .from('team_rubric_mapping')
    .select('team_name, rubric_id, rubrics!inner(is_active, created_at)')
    .eq('rubrics.is_active', true)
  if (error) throw new Error(error.message)
  const mappings = pickNewestMappings((data ?? []) as unknown as MappingRow[])
  const rubricIds = [...new Set(LIBRARY_CHANNELS.map((c) => mappings.get(c)?.rubric_id).filter((v): v is string => !!v))]
  const { data: categories, error: catError } = await db
    .from('rubric_categories')
    .select('rubric_id, name, sort_order, rubric_parameters(id, name, sort_order)')
    .in('rubric_id', rubricIds)
    .order('sort_order')
  if (catError) throw new Error(catError.message)

  const byRubric = new Map<string, ParameterOption[]>()
  for (const c of (categories ?? []) as unknown as { rubric_id: string; name: string; rubric_parameters: { id: string; name: string; sort_order: number }[] }[]) {
    const list = byRubric.get(c.rubric_id) ?? []
    for (const p of [...c.rubric_parameters].sort((a, b) => a.sort_order - b.sort_order).filter((x) => isAudibleParameter(x.name))) list.push({ id: p.id, name: p.name, category: c.name })
    byRubric.set(c.rubric_id, list)
  }
  const out: Record<string, { rubricId: string; parameters: ParameterOption[] }> = {}
  for (const channel of LIBRARY_CHANNELS) {
    const rubricId = mappings.get(channel)?.rubric_id
    if (rubricId) out[channel] = { rubricId, parameters: byRubric.get(rubricId) ?? [] }
  }
  return out
}

export async function loadCourseOptions(): Promise<CourseOption[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('library_courses')
  if (error) throw new Error(`Could not load the course list: ${error.message}`)
  return mergeCourses((data ?? []) as unknown as { course_name: string; sold_7d: number; sold_90d: number }[])
}

export interface SourceCall {
  callId: string
  leadId: string
  startedAt: string
  file: string
  seconds: number
  bytesPerSecond: number
  dataOffset: number
  owner: { id: string; name: string; team: string | null } | null
}

/**
 * Re-reads the call from the CRM (never trusting the browser) and checks it can
 * still go in the library. Used by the add page and again on saving.
 */
export async function loadSourceCall(callId: string, leadId: string, actorId: string): Promise<{ ok: true; call: SourceCall } | { ok: false; error: string }> {
  let raw
  try {
    raw = await getCallById(callId, actorId)
  } catch {
    return { ok: false, error: 'Could not reach the CRM to check this call — please try again.' }
  }
  if (!raw || String(raw.lead_id) !== String(leadId)) return { ok: false, error: 'That call was not found on this lead in the CRM.' }
  if (!isRecordingFilename(raw.recording_url)) return { ok: false, error: 'This call has no recording.' }
  const startedAt = crmTimestamp(raw.started_at)
  if (!startedAt || daysLeft(startedAt) === 0) return { ok: false, error: 'This call is more than 60 days old, so it cannot be added.' }

  const info = await inspectRecording(raw.recording_url)
  if (info === 'missing') return { ok: false, error: 'The CRM no longer has this recording.' }
  if (info === 'unsupported') return { ok: false, error: 'This recording is in a format the library cannot cut.' }
  if (info === 'unreachable') return { ok: false, error: 'Could not reach the recording server — please try again.' }

  const match = await findCallOwner(raw.created_by, actorId)
  let owner: SourceCall['owner'] = null
  if (match) {
    const { data } = await getSupabaseAdmin().from('users').select('id, name, team_name').eq('id', match.id).maybeSingle()
    if (data) owner = { id: data.id, name: data.name, team: data.team_name }
  }
  return {
    ok: true,
    call: { callId: String(raw.id), leadId: String(raw.lead_id), startedAt, file: raw.recording_url, ...info, owner },
  }
}

/** The lead's class as a number, or null — a CRM failure never blocks adding a clip. */
export async function leadClass(leadId: string, actorId: string): Promise<number | null> {
  try {
    return classFromCode((await getLeadSummary(leadId, actorId))?.classCode ?? null)
  } catch {
    return null
  }
}

/** How many clips this coach has added in the current calendar month (Dhaka). */
export async function myClipsThisMonth(userId: string): Promise<number> {
  const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7)
  const { count, error } = await getSupabaseAdmin()
    .from('library_clips')
    .select('id', { count: 'exact', head: true })
    .eq('added_by', userId)
    .is('removed_at', null)
    .gte('created_at', `${month}-01T00:00:00+06:00`)
  if (error) throw new Error(error.message)
  return count ?? 0
}

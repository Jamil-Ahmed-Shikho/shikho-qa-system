// Call Library reads (server only).
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { getCallById, getLeadSummary } from '@/lib/crm/client'
import { findCallOwner } from '@/lib/audits/agent-matching'
import { crmTimestamp } from '@/lib/crm/time.mjs'
import { pickNewestMappings, type MappingRow } from '@/lib/audits/rubric-mapping'
import { isRecordingFilename } from '@/lib/crm/recording'
import { inspectRecording } from './audio'
import { classFromCode, daysLeft, isAudibleParameter, mergeCourses, type CourseOption, LIBRARY_CHANNELS, SUGGEST_DAYS, SUGGEST_MIN_SCORE, SUGGEST_MIN_SECONDS } from './rules'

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
  useful_count: number
  mine_useful: boolean
  /** Names of those who recommended this clip to the signed-in counselor. */
  recommended_by: string[]
}

export interface Recipient { id: string; name: string; team: string; leader: string; /** assigned to the viewing Sales Coach */ mine: boolean }

/** Counselors who can be sent a clip: active, with a login. A Team Lead gets only their own team. */
export async function loadRecipients(viewer: { id: string; role: string }): Promise<Recipient[]> {
  const db = getSupabaseAdmin()
  const all: { id: string; name: string; team_name: string | null; team_leader_id: string | null; quality_auditor_id: string | null }[] = []
  for (let from = 0; ; from += 1000) {
    let q = db.from('users').select('id, name, team_name, team_leader_id, quality_auditor_id')
      .eq('role', 'agent').eq('is_active', true).eq('account_status', 'active')
      .in('team_name', LIBRARY_CHANNELS)
    if (viewer.role === 'team_lead') q = q.eq('team_leader_id', viewer.id)
    const { data, error } = await q.order('name').order('id').range(from, from + 999)
    if (error) throw new Error(error.message)
    all.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const leaderIds = [...new Set(all.map((a) => a.team_leader_id).filter((v): v is string => !!v))]
  const { data: leaders } = await db.from('users').select('id, name').in('id', leaderIds)
  const names = new Map((leaders ?? []).map((l) => [l.id, l.name]))
  return all.map((a) => ({ id: a.id, name: a.name, team: a.team_name ?? '', leader: names.get(a.team_leader_id ?? '') ?? 'No Team Lead', mine: a.quality_auditor_id === viewer.id }))
}

/** The parameters this counselor failed most in the last 60 days (only ones that can be heard). */
export async function loadWeakParameters(agentId: string): Promise<string[]> {
  const supabase = await getSupabaseServer()
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('audits')
    .select('audit_parameter_results(passed, rubric_parameters(name))')
    .eq('agent_id', agentId).eq('check_mode', 'audit').neq('status', 'draft')
    .gte('submitted_at', since)
    .limit(500)
  if (error) throw new Error(error.message)
  const fails = new Map<string, number>()
  for (const a of (data ?? []) as unknown as { audit_parameter_results: { passed: boolean; rubric_parameters: { name: string } | null }[] }[]) {
    for (const r of a.audit_parameter_results) {
      const name = r.rubric_parameters?.name
      if (!r.passed && name && isAudibleParameter(name)) fails.set(name, (fails.get(name) ?? 0) + 1)
    }
  }
  return [...fails.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name)
}

export interface SuggestedCall {
  callId: string
  leadId: string
  agentName: string
  team: string
  score: number
  startedAt: string
  seconds: number
}

/** Recent high-scoring audited calls not yet in the library — at most two per counselor. */
export async function loadSuggestedCalls(): Promise<SuggestedCall[]> {
  const supabase = await getSupabaseServer()
  const since = new Date(Date.now() - SUGGEST_DAYS * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('audits')
    .select('crm_call_id, crm_lead_id, score_percent, call_started_at, call_ended_at, call_recording_url, agent_id, agent:users!audits_agent_id_fkey(name, team_name, is_active)')
    .eq('check_mode', 'audit').neq('status', 'draft').eq('critical_fail', false)
    .is('superseded_by', null).is('review_request_id', null)
    .gte('score_percent', SUGGEST_MIN_SCORE).gte('call_started_at', since)
    .not('crm_call_id', 'is', null)
    .order('score_percent', { ascending: false }).order('call_started_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(error.message)

  const { data: used, error: usedError } = await getSupabaseAdmin()
    .from('library_clips').select('crm_call_id').gte('call_started_at', since)
  if (usedError) throw new Error(usedError.message)
  const taken = new Set((used ?? []).map((u) => u.crm_call_id))

  const perAgent = new Map<string, number>()
  const out: SuggestedCall[] = []
  for (const a of (data ?? []) as unknown as {
    crm_call_id: string; crm_lead_id: string; score_percent: number; call_started_at: string; call_ended_at: string | null
    call_recording_url: string | null; agent_id: string; agent: { name: string; team_name: string | null; is_active: boolean } | null
  }[]) {
    const seconds = a.call_ended_at ? Math.round((Date.parse(a.call_ended_at) - Date.parse(a.call_started_at)) / 1000) : 0
    if (!a.agent?.is_active || !LIBRARY_CHANNELS.includes(a.agent.team_name ?? '')) continue
    if (!isRecordingFilename(a.call_recording_url) || seconds < SUGGEST_MIN_SECONDS || taken.has(a.crm_call_id)) continue
    const n = perAgent.get(a.agent_id) ?? 0
    if (n >= 2) continue
    perAgent.set(a.agent_id, n + 1)
    out.push({ callId: a.crm_call_id, leadId: a.crm_lead_id, agentName: a.agent.name, team: a.agent.team_name!, score: Number(a.score_percent), startedAt: a.call_started_at, seconds })
  }
  return out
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

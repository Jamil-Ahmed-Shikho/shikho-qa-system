'use server'
import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { loadChannelParameters, loadCourseOptions, loadSourceCall, leadClass } from './service'
import { CLIP_MAX_SECONDS, CLIP_MIN_SECONDS, COACH_ROLES, LIBRARY_CHANNELS, NOTE_MAX } from './rules'

type Result = { ok: true } | { ok: false; error: string }

export interface NewClip {
  callId: string
  leadId: string
  agentId: string | null // used only when the CRM cannot say who took the call
  start: number
  end: number
  parameterIds: string[]
  course: string | null
  note: string
}

export async function addClip(input: NewClip): Promise<Result> {
  const user = await getAuthUser()
  if (!user || !COACH_ROLES.includes(user.role)) return { ok: false, error: 'Only Sales Coaches and admins can add clips.' }
  try {
    const start = Math.floor(Number(input.start))
    const end = Math.floor(Number(input.end))
    const note = (input.note ?? '').trim()
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return { ok: false, error: 'Mark a start and a later end.' }
    if (end - start < CLIP_MIN_SECONDS) return { ok: false, error: `A clip must be at least ${CLIP_MIN_SECONDS} seconds.` }
    if (end - start > CLIP_MAX_SECONDS) return { ok: false, error: 'A clip can be at most 5 minutes.' }
    if (!note || note.length > NOTE_MAX) return { ok: false, error: `Write what to copy from this clip (up to ${NOTE_MAX} characters).` }
    if (!input.parameterIds?.length) return { ok: false, error: 'Tick at least one parameter.' }

    const source = await loadSourceCall(input.callId, input.leadId, user.profile.id)
    if (!source.ok) return source
    const call = source.call
    if (end > call.seconds) return { ok: false, error: 'The end is past the end of the recording.' }

    const agentId = call.owner?.id ?? input.agentId
    if (!agentId) return { ok: false, error: 'Choose the counselor who took this call.' }
    const db = getSupabaseAdmin()
    const { data: agent } = await db.from('users').select('team_name, role').eq('id', agentId).maybeSingle()
    if (!agent || agent.role !== 'agent') return { ok: false, error: 'That counselor was not found.' }
    const team = agent.team_name ?? ''
    if (!LIBRARY_CHANNELS.includes(team)) return { ok: false, error: `The library does not take ${team || 'teamless'} calls.` }

    const channel = (await loadChannelParameters())[team]
    const chosen = channel?.parameters.filter((p) => input.parameterIds.includes(p.id)) ?? []
    if (!chosen.length || chosen.length !== new Set(input.parameterIds).size) {
      return { ok: false, error: `Those parameters are not on the ${team} scorecard — reload the page.` }
    }
    if (input.course && !(await loadCourseOptions()).some((c) => c.label === input.course)) {
      return { ok: false, error: 'Choose a course from the list.' }
    }
    const classNo = await leadClass(call.leadId, user.profile.id)

    const { data: clip, error } = await db
      .from('library_clips')
      .insert({
        crm_call_id: call.callId,
        crm_lead_id: call.leadId,
        agent_id: agentId,
        team_name: team,
        rubric_id: channel.rubricId,
        call_started_at: call.startedAt,
        recording_file: call.file,
        bytes_per_second: call.bytesPerSecond,
        data_offset: call.dataOffset,
        start_seconds: start,
        end_seconds: end,
        class_label: classNo ? `Class ${classNo}` : null,
        course_label: input.course || null,
        note,
        added_by: user.profile.id,
      })
      .select('id')
      .single()
    if (error) throw new Error(error.message)

    const { error: paramError } = await db
      .from('library_clip_parameters')
      .insert(chosen.map((p) => ({ clip_id: clip.id, parameter_id: p.id, name: p.name })))
    if (paramError) {
      await db.from('library_clips').delete().eq('id', clip.id)
      throw new Error(paramError.message)
    }
    revalidatePath('/library')
    return { ok: true }
  } catch (err) {
    console.error(err)
    return { ok: false, error: 'Could not save the clip — please try again.' }
  }
}

export async function removeClip(id: string): Promise<Result> {
  const user = await getAuthUser()
  if (!user || !COACH_ROLES.includes(user.role)) return { ok: false, error: 'Not allowed.' }
  let query = getSupabaseAdmin()
    .from('library_clips')
    .update({ removed_at: new Date().toISOString(), removed_by: user.profile.id })
    .eq('id', id)
    .is('removed_at', null)
  // A Sales Coach removes their own clips; a manager or admin any clip.
  if (user.role === 'qa_auditor') query = query.eq('added_by', user.profile.id)
  const { data, error } = await query.select('id')
  if (error) return { ok: false, error: 'Could not remove the clip.' }
  if (!data?.length) return { ok: false, error: 'You can only remove clips you added.' }
  revalidatePath('/library')
  return { ok: true }
}

export async function logListen(clipId: string, secondsHeard: number): Promise<{ listened: boolean }> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('library_log_listen', { p_clip_id: clipId, p_seconds: Math.floor(secondsHeard) })
  if (error) console.error(error.message)
  return { listened: data === true }
}

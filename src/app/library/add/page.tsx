import { redirect } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { AddClipForm } from '@/components/library/AddClipForm'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer } from '@/lib/supabase/server'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { sourceUrl } from '@/lib/library/audio'
import { leadClass, loadChannelParameters, loadCourseOptions, loadSourceCall } from '@/lib/library/service'
import { clock, COACH_ROLES, daysLeft, LIBRARY_CHANNELS } from '@/lib/library/rules'

export default async function AddClipPage({ searchParams }: { searchParams: Promise<{ call?: string; lead?: string }> }) {
  const user = await getAuthUser()
  if (!user) redirect('/auth/login')
  if (!COACH_ROLES.includes(user.role)) redirect('/library')
  const { call: callId, lead: leadId } = await searchParams

  const back = <BackLink href={leadId && /^\d+$/.test(leadId) ? `/audits/leads/${leadId}` : '/library'} label={leadId ? 'Back to call list' : 'Call Library'} />
  const fail = (message: string) => (
    <div>
      {back}
      <div role="alert" style={{ padding: '16px 20px', borderRadius: 'var(--radius-md)', background: 'var(--alert-light)', borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--alert)', color: 'var(--alert)', fontSize: '14px' }}>{message}</div>
    </div>
  )
  if (!callId || !leadId || !/^\d+$/.test(callId) || !/^\d+$/.test(leadId)) return fail('Open a call first, then choose "Add to library".')

  const source = await loadSourceCall(callId, leadId, user.profile.id)
  if (!source.ok) return fail(source.error)
  const call = source.call
  if (call.owner && !LIBRARY_CHANNELS.includes(call.owner.team ?? '')) return fail(`The library does not take ${call.owner.team ?? 'teamless'} calls.`)

  const [channels, courses, classNo, agents] = await Promise.all([
    loadChannelParameters(),
    loadCourseOptions(),
    leadClass(leadId, user.profile.id),
    call.owner ? Promise.resolve([]) : loadAgents(),
  ])
  const supabase = await getSupabaseServer()
  const { data: existing } = await supabase.rpc('library_list')
  const already = ((existing ?? []) as { id: string; agent_id: string; start_seconds: number; end_seconds: number; call_started_at: string }[])
    .filter((c) => c.agent_id === call.owner?.id && new Date(c.call_started_at).getTime() === new Date(call.startedAt).getTime())

  return (
    <div>
      {back}
      <h1>Add to Call Library</h1>
      <p className="lib-sub">
        {call.owner ? `${call.owner.name} · ${call.owner.team}` : 'Counselor not matched'} · {formatDhakaDateTime(call.startedAt)} · {clock(call.seconds)} · stays {daysLeft(call.startedAt)} more days
      </p>
      {already.length > 0 && (
        <p style={{ fontSize: '13px', color: 'var(--highlight)', fontWeight: 600, margin: '0 0 12px' }}>
          Already in the library from this call: {already.map((c) => `${clock(c.start_seconds)}–${clock(c.end_seconds)}`).join(', ')}
        </p>
      )}
      <AddClipForm
        callId={call.callId}
        leadId={call.leadId}
        audioSrc={sourceUrl(call.file)}
        ownerTeam={call.owner?.team ?? null}
        agents={agents}
        parametersByChannel={Object.fromEntries(Object.entries(channels).map(([k, v]) => [k, v.parameters]))}
        courses={courses}
        classNo={classNo}
      />
    </div>
  )
}

async function loadAgents(): Promise<{ id: string; name: string; team: string }[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('users')
    .select('id, name, team_name')
    .eq('role', 'agent')
    .eq('is_active', true)
    .in('team_name', LIBRARY_CHANNELS)
    .order('name')
    .limit(1000)
  if (error) throw new Error(error.message)
  return (data ?? []).map((a) => ({ id: a.id, name: a.name, team: a.team_name as string }))
}

// Call Library, part three: who is listening, and whether audit results change afterwards.
// WHO a viewer sees is decided by the database: counselors and audits are read with the
// viewer's own session, so RLS gives a Team Lead their team, a Manager their chain and
// quality staff everyone. Listening rows (no RLS policy) are then filtered to those people.
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { isAudibleParameter, LIBRARY_CHANNELS } from './rules'

const PAGE = 1000
/** Audits this many days before a first listen count as "before". */
export const IMPROVEMENT_WINDOW_DAYS = 60

async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(`Library report: ${error.message}`)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

interface Person { id: string; name: string; team_name: string; team_leader_id: string | null }
interface Listen { clip_id: string; user_id: string; listened: boolean; first_at: string }
interface Clip { id: string; agent_id: string; added_by: string; created_at: string; removed_at: string | null; missing_since: string | null; call_started_at: string; team_name: string; library_clip_parameters: { name: string }[] }
interface Rec { clip_id: string; agent_id: string; recommended_by: string; created_at: string }

async function loadBase(channel: string) {
  const session = await getSupabaseServer()
  const admin = getSupabaseAdmin()
  const [people, listens, clips, recs] = await Promise.all([
    all<Person>((a, b) => session.from('users').select('id, name, team_name, team_leader_id')
      .eq('role', 'agent').eq('is_active', true).eq('account_status', 'active')
      .in('team_name', channel ? [channel] : LIBRARY_CHANNELS).order('name').order('id').range(a, b)),
    all<Listen>((a, b) => admin.from('library_clip_listens').select('clip_id, user_id, listened, first_at').order('clip_id').order('user_id').range(a, b)),
    all<Clip>((a, b) => admin.from('library_clips')
      .select('id, agent_id, added_by, created_at, removed_at, missing_since, call_started_at, team_name, library_clip_parameters(name)')
      .order('id').range(a, b)),
    all<Rec>((a, b) => admin.from('library_recommendations').select('clip_id, agent_id, recommended_by, created_at')
      .order('clip_id').order('agent_id').order('recommended_by').range(a, b)),
  ])
  return { people, listens, clips, recs }
}

async function namesOf(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((v): v is string => !!v))]
  const out = new Map<string, string>()
  for (let i = 0; i < unique.length; i += 150) {
    const { data, error } = await getSupabaseAdmin().from('users').select('id, name').in('id', unique.slice(i, i + 150))
    if (error) throw new Error(error.message)
    for (const u of data ?? []) out.set(u.id, u.name)
  }
  return out
}

const isLive = (c: Clip) => !c.removed_at && !c.missing_since && Date.parse(c.call_started_at) > Date.now() - 60 * 86_400_000

export async function loadListeningReport(from: Date, to: Date, channel: string) {
  const { people, listens, clips, recs } = await loadBase(channel)
  const inScope = new Set(people.map((p) => p.id))
  const clipById = new Map(clips.map((c) => [c.id, c]))
  const inPeriod = (iso: string) => Date.parse(iso) >= from.getTime() && Date.parse(iso) < to.getTime()

  const scoped = listens.filter((l) => l.listened && inScope.has(l.user_id))
  const heard = scoped.filter((l) => inPeriod(l.first_at))
  const everHeard = new Set(scoped.map((l) => `${l.clip_id}:${l.user_id}`))

  const perPerson = new Map<string, number>()
  const perClip = new Map<string, number>()
  for (const l of heard) {
    perPerson.set(l.user_id, (perPerson.get(l.user_id) ?? 0) + 1)
    perClip.set(l.clip_id, (perClip.get(l.clip_id) ?? 0) + 1)
  }

  // One line per counselor and clip still waiting, however many people recommended it.
  const waiting = new Map<string, Rec>()
  const sent = new Set<string>()
  const done = new Set<string>()
  for (const r of recs) {
    const clip = clipById.get(r.clip_id)
    if (!clip || !inScope.has(r.agent_id)) continue
    const key = `${r.clip_id}:${r.agent_id}`
    if (inPeriod(r.created_at)) {
      sent.add(key)
      if (everHeard.has(key)) done.add(key)
    }
    const old = waiting.get(key)
    if (isLive(clip) && !everHeard.has(key) && (!old || r.created_at < old.created_at)) waiting.set(key, r)
  }

  const names = await namesOf([
    ...people.map((p) => p.team_leader_id), ...clips.map((c) => c.agent_id), ...clips.map((c) => c.added_by),
    ...[...waiting.values()].map((r) => r.recommended_by),
  ])
  const personName = new Map(people.map((p) => [p.id, p.name]))
  const describe = (c: Clip) => ({ counselor: names.get(c.agent_id) ?? '—', parameters: c.library_clip_parameters.map((p) => p.name).join(', ') })

  const teams = new Map<string, { leader: string; counselors: number; listeners: number; clips: number; waiting: number }>()
  const waitingByPerson = new Map<string, number>()
  for (const r of waiting.values()) waitingByPerson.set(r.agent_id, (waitingByPerson.get(r.agent_id) ?? 0) + 1)
  for (const p of people) {
    const leader = names.get(p.team_leader_id ?? '') ?? 'No Team Lead'
    const t = teams.get(leader) ?? { leader, counselors: 0, listeners: 0, clips: 0, waiting: 0 }
    t.counselors++
    if (perPerson.has(p.id)) t.listeners++
    t.clips += perPerson.get(p.id) ?? 0
    t.waiting += waitingByPerson.get(p.id) ?? 0
    teams.set(leader, t)
  }

  const liveClips = clips.filter((c) => isLive(c) && (!channel || c.team_name === channel))
  const coaches = new Map<string, number>()
  for (const c of clips) {
    if (inPeriod(c.created_at) && !c.removed_at && (!channel || c.team_name === channel)) coaches.set(c.added_by, (coaches.get(c.added_by) ?? 0) + 1)
  }

  return {
    counselors: people.length,
    listeners: perPerson.size,
    clipsHeard: heard.length,
    sent: sent.size,
    sentHeard: done.size,
    teams: [...teams.values()].sort((a, b) => b.listeners / b.counselors - a.listeners / a.counselors || a.leader.localeCompare(b.leader)),
    notListened: people.filter((p) => !perPerson.has(p.id)).map((p) => ({ name: p.name, team: p.team_name, leader: names.get(p.team_leader_id ?? '') ?? 'No Team Lead' })),
    waiting: [...waiting.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({
      counselor: personName.get(r.agent_id) ?? '—',
      by: names.get(r.recommended_by) ?? '—',
      days: Math.floor((Date.now() - Date.parse(r.created_at)) / 86_400_000),
      clip: describe(clipById.get(r.clip_id)!),
    })),
    topClips: [...perClip.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ ...describe(clipById.get(id)!), listens: n })),
    liveClips: liveClips.length,
    unheardClips: liveClips.filter((c) => !scoped.some((l) => l.clip_id === c.id)).length,
    coaches: [...coaches.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ name: names.get(id) ?? '—', clips: n })),
  }
}

export async function loadImprovementReport(channel: string) {
  const { people, listens, clips } = await loadBase(channel)
  const inScope = new Map(people.map((p) => [p.id, p.name]))
  const clipById = new Map(clips.map((c) => [c.id, c]))

  // First time each counselor listened to somebody else's clip on each parameter.
  const first = new Map<string, { agentId: string; parameter: string; at: number }>()
  for (const l of listens) {
    const clip = clipById.get(l.clip_id)
    if (!l.listened || !clip || !inScope.has(l.user_id) || clip.agent_id === l.user_id) continue
    for (const { name } of clip.library_clip_parameters) {
      if (!isAudibleParameter(name)) continue
      const key = `${l.user_id}|${name}`
      const at = Date.parse(l.first_at)
      if (!first.has(key) || at < first.get(key)!.at) first.set(key, { agentId: l.user_id, parameter: name, at })
    }
  }

  const agentIds = [...new Set([...first.values()].map((f) => f.agentId))]
  const results = new Map<string, { at: number; passed: boolean }[]>()
  if (agentIds.length) {
    const session = await getSupabaseServer()
    const since = new Date(Math.min(...[...first.values()].map((f) => f.at)) - IMPROVEMENT_WINDOW_DAYS * 86_400_000).toISOString()
    for (let i = 0; i < agentIds.length; i += 100) {
      const audits = await all<{ agent_id: string; submitted_at: string; audit_parameter_results: { passed: boolean; rubric_parameters: { name: string } | null }[] }>((a, b) =>
        session.from('audits').select('agent_id, submitted_at, audit_parameter_results(passed, rubric_parameters(name))')
          .in('agent_id', agentIds.slice(i, i + 100)).eq('check_mode', 'audit').neq('status', 'draft').is('superseded_by', null)
          .gte('submitted_at', since).order('submitted_at').order('id').range(a, b))
      for (const audit of audits) {
        for (const r of audit.audit_parameter_results) {
          const key = `${audit.agent_id}|${r.rubric_parameters?.name}`
          if (!first.has(key)) continue
          if (!results.has(key)) results.set(key, [])
          results.get(key)!.push({ at: Date.parse(audit.submitted_at), passed: r.passed })
        }
      }
    }
  }

  const byParameter = new Map<string, { parameter: string; counselors: number; before: number; beforeFail: number; after: number; afterFail: number }>()
  const byPerson: { name: string; parameter: string; before: number; beforeFail: number; after: number; afterFail: number }[] = []
  let waitingForAudit = 0
  for (const [key, f] of first) {
    const rows = results.get(key) ?? []
    const before = rows.filter((r) => r.at < f.at && r.at >= f.at - IMPROVEMENT_WINDOW_DAYS * 86_400_000)
    const after = rows.filter((r) => r.at >= f.at)
    if (!before.length || !after.length) {
      waitingForAudit++
      continue
    }
    const one = { before: before.length, beforeFail: before.filter((r) => !r.passed).length, after: after.length, afterFail: after.filter((r) => !r.passed).length }
    byPerson.push({ name: inScope.get(f.agentId) ?? '—', parameter: f.parameter, ...one })
    const t = byParameter.get(f.parameter) ?? { parameter: f.parameter, counselors: 0, before: 0, beforeFail: 0, after: 0, afterFail: 0 }
    t.counselors++
    t.before += one.before
    t.beforeFail += one.beforeFail
    t.after += one.after
    t.afterFail += one.afterFail
    byParameter.set(f.parameter, t)
  }

  return {
    parameters: [...byParameter.values()].sort((a, b) => b.counselors - a.counselors || a.parameter.localeCompare(b.parameter)),
    // Only people who had something to improve: at least one miss before listening.
    people: byPerson.filter((p) => p.beforeFail > 0).sort((a, b) => a.name.localeCompare(b.name)),
    waitingForAudit,
  }
}

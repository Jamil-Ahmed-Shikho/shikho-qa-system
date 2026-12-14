// ============================================================
// SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager coaching & re-audit
// queues (schema_136, 2026-12-13). Two of the three "STILL TO BUILD"
// screens schema_126 itself flagged: a list of Zero-Seller/PIP agents
// to coach (with log/complete/cancel actions), and a re-audit
// assignment queue (pick a real audit, assign it, see its outcome).
// Both call the SECURITY DEFINER functions from schema_136, which do
// their own role check (super_admin/qa_manager only) and scope to the
// Deputy Manager's own owned team(s) via dm_owned_teams() (schema_126).
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'

export interface DmCoachingCandidate {
  agentId: string
  agentName: string
  teamName: string | null
  siteName: string | null
  coachingType: 'zero_seller' | 'pip'
  context: string
  lastSessionAt: string | null
  lastSessionStatus: string | null
}

export interface DmCoachingSession {
  id: string
  agentId: string
  agentName: string | null
  sessionType: 'zero_seller' | 'pip'
  scheduledAt: string
  status: 'scheduled' | 'completed' | 'cancelled'
  notes: string | null
}

export interface DmReauditCandidate {
  auditId: string
  agentId: string
  agentName: string
  salesCoachId: string
  salesCoachName: string
  scorePercent: number | null
  submittedAt: string
}

export interface DmReauditQueueRow {
  assignmentId: string
  originalAuditId: string
  reauditAuditId: string
  agentId: string
  agentName: string
  salesCoachId: string
  salesCoachName: string
  originalScore: number | null
  assignedAt: string
  reauditStatus: 'draft' | 'submitted'
  deviationPoints: number | null
  qualityPct: number | null
  completedAt: string | null
}

/** Which Deputy Manager's queue to show: themself if they ARE one, else (Super Admin
 *  browsing) whichever real Deputy Manager currently owns a team — there is only one
 *  today (schema_126), so no selector is built until a second one exists. */
export async function resolveDmTarget(viewerId: string, viewerRole: string): Promise<{ id: string; name: string } | null> {
  const supabase = await getSupabaseServer()
  if (viewerRole === 'qa_manager') {
    const { data } = await supabase.from('users').select('id, name').eq('id', viewerId).maybeSingle()
    return data ? { id: data.id, name: data.name } : null
  }
  const { data } = await supabase
    .from('dm_channel_ownership')
    .select('deputy_manager_id, deputy_manager:users!dm_channel_ownership_deputy_manager_id_fkey(id, name)')
    .is('effective_to', null)
    .limit(1)
    .maybeSingle()
  if (!data) return null
  const dm = Array.isArray(data.deputy_manager) ? data.deputy_manager[0] : data.deputy_manager
  return dm ? { id: dm.id as string, name: dm.name as string } : null
}

export async function loadDmCoachingCandidates(dmId: string): Promise<DmCoachingCandidate[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('dm_coaching_candidates', { p_dm_id: dmId })
  if (error) throw new Error(`Could not load who needs coaching: ${error.message}`)
  return (data ?? []).map((r: {
    agent_id: string; agent_name: string; team_name: string | null; site_name: string | null
    coaching_type: 'zero_seller' | 'pip'; context: string; last_session_at: string | null; last_session_status: string | null
  }) => ({
    agentId: r.agent_id, agentName: r.agent_name, teamName: r.team_name, siteName: r.site_name,
    coachingType: r.coaching_type, context: r.context, lastSessionAt: r.last_session_at, lastSessionStatus: r.last_session_status,
  }))
}

/** Logged sessions, newest first, scoped by RLS to this DM's own rows (unrestricted for
 *  super_admin/qa_manager — dm_coaching_sessions_select, schema_126). */
export async function loadDmCoachingSessions(dmId: string, limit = 40): Promise<DmCoachingSession[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase
    .from('dm_coaching_sessions')
    .select('id, agent_id, session_type, scheduled_at, status, notes, agent:users!dm_coaching_sessions_agent_id_fkey(name)')
    .eq('deputy_manager_id', dmId)
    .order('scheduled_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`Could not load logged coaching sessions: ${error.message}`)
  return (data ?? []).map((r) => {
    const agent = Array.isArray(r.agent) ? r.agent[0] : r.agent
    return {
      id: r.id, agentId: r.agent_id, agentName: (agent as { name: string } | null)?.name ?? null,
      sessionType: r.session_type as 'zero_seller' | 'pip', scheduledAt: r.scheduled_at, status: r.status as DmCoachingSession['status'], notes: r.notes,
    }
  })
}

export async function loadDmReauditCandidates(dmId: string, limit = 30): Promise<DmReauditCandidate[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('dm_reaudit_candidates', { p_dm_id: dmId, p_limit: limit })
  if (error) throw new Error(`Could not load audits available for calibration re-audit: ${error.message}`)
  return (data ?? []).map((r: {
    audit_id: string; agent_id: string; agent_name: string; sales_coach_id: string; sales_coach_name: string
    score_percent: number | null; submitted_at: string
  }) => ({
    auditId: r.audit_id, agentId: r.agent_id, agentName: r.agent_name, salesCoachId: r.sales_coach_id, salesCoachName: r.sales_coach_name,
    scorePercent: r.score_percent === null ? null : Number(r.score_percent), submittedAt: r.submitted_at,
  }))
}

export async function loadDmReauditQueue(dmId: string): Promise<DmReauditQueueRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('dm_reaudit_queue', { p_dm_id: dmId })
  if (error) throw new Error(`Could not load the re-audit queue: ${error.message}`)
  return (data ?? []).map((r: {
    assignment_id: string; original_audit_id: string; reaudit_audit_id: string
    agent_id: string; agent_name: string; sales_coach_id: string; sales_coach_name: string
    original_score: number | null; assigned_at: string
    reaudit_status: 'draft' | 'submitted'; deviation_points: number | null; quality_pct: number | null; completed_at: string | null
  }) => ({
    assignmentId: r.assignment_id, originalAuditId: r.original_audit_id, reauditAuditId: r.reaudit_audit_id,
    agentId: r.agent_id, agentName: r.agent_name, salesCoachId: r.sales_coach_id, salesCoachName: r.sales_coach_name,
    originalScore: r.original_score === null ? null : Number(r.original_score), assignedAt: r.assigned_at,
    reauditStatus: r.reaudit_status, deviationPoints: r.deviation_points === null ? null : Number(r.deviation_points),
    qualityPct: r.quality_pct === null ? null : Number(r.quality_pct), completedAt: r.completed_at,
  }))
}

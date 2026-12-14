'use server'
// ============================================================
// SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager coaching & re-audit
// actions (schema_136). Return { ok, error } objects, never throw (§14).
// Every write goes through its own SECURITY DEFINER function
// (dm_log_coaching_session / dm_set_coaching_session_status, schema_126;
// dm_assign_reaudit, schema_126) — these actions only add a friendlier
// error and refresh the page, same shape as ojt/actions.ts.
// ============================================================

import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'

export type ActionResult = { ok: true } | { ok: false; error: string }
export type AssignReauditResult = { ok: true; reauditId: string } | { ok: false; error: string }

function plain(message: string): string {
  if (/row-level security|permission denied/i.test(message)) return 'You are not allowed to do that.'
  return message
}

async function dmActor() {
  const user = await getAuthUser()
  if (!user) return { ok: false as const, error: 'You are not signed in.' }
  if (!['super_admin', 'qa_manager'].includes(user.role)) {
    return { ok: false as const, error: 'Only a Super Admin or Deputy Manager can do this.' }
  }
  return { ok: true as const, user }
}

export async function logCoachingSessionAction(
  agentId: string, sessionType: 'zero_seller' | 'pip', scheduledAt: string, notes: string
): Promise<ActionResult> {
  const a = await dmActor()
  if (!a.ok) return a

  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('dm_log_coaching_session', {
    p_agent_id: agentId, p_session_type: sessionType, p_scheduled_at: scheduledAt, p_notes: notes.trim() || null,
  })
  if (error) return { ok: false, error: plain(error.message) }

  await writeAuditLogs([{
    actor_id: a.user.profile.id, action: 'dm_coaching.logged', table_name: 'dm_coaching_sessions', record_id: agentId,
    after_data: { session_type: sessionType, scheduled_at: scheduledAt },
  }])
  revalidatePath('/admin/dm-coaching')
  return { ok: true }
}

export async function setCoachingSessionStatusAction(sessionId: string, status: 'completed' | 'cancelled'): Promise<ActionResult> {
  const a = await dmActor()
  if (!a.ok) return a

  const supabase = await getSupabaseServer()
  const { error } = await supabase.rpc('dm_set_coaching_session_status', { p_session_id: sessionId, p_status: status })
  if (error) return { ok: false, error: plain(error.message) }

  await writeAuditLogs([{ actor_id: a.user.profile.id, action: 'dm_coaching.status', table_name: 'dm_coaching_sessions', record_id: sessionId, after_data: { status } }])
  revalidatePath('/admin/dm-coaching')
  return { ok: true }
}

export async function assignReauditAction(originalAuditId: string): Promise<AssignReauditResult> {
  const a = await dmActor()
  if (!a.ok) return a

  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('dm_assign_reaudit', { p_original_audit_id: originalAuditId })
  if (error) return { ok: false, error: plain(error.message) }

  await writeAuditLogs([{ actor_id: a.user.profile.id, action: 'dm_reaudit.assigned', table_name: 'dm_reaudit_assignments', record_id: originalAuditId, after_data: { reaudit_audit_id: data } }])
  revalidatePath('/admin/dm-coaching')
  // The caller (client component) navigates to /audits/{reauditId} itself, same convention
  // as startAuditAction — a server action must never redirect() itself (§14).
  return { ok: true, reauditId: data as string }
}

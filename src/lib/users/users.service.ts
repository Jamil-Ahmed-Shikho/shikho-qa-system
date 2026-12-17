// ============================================================
// SHIKHO QA SYSTEM — User management service (§2, §7)
// Server-only. Writes use the service-role client (creating Supabase
// Auth accounts requires it) — so every function here re-checks the
// actor's role itself instead of leaning on RLS.
// ============================================================

import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import type { AccountStatus, AuthUser, UserProfile, UserRole } from '@/types/database.types'
import { canManageRole, TAG_FIELDS, type TagField } from './constants'
import { generateTempPassword } from './password'
import { validateTeamLeaderRequired, type NormalizedUserInput } from './validation'

export type TagIds = Record<TagField, string | null>
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const EMPTY_TAGS: TagIds = {
  team_leader_id: null,
  manager_id: null,
  quality_auditor_id: null,
  trainer_id: null,
}
export { EMPTY_TAGS }

// ── Guards ───────────────────────────────────────────────────

export async function requireUserAdmin(): Promise<AuthUser> {
  const user = await getAuthUser()
  if (!user || !['super_admin', 'qa_manager'].includes(user.role)) {
    throw new Error('Forbidden — only Super Admin / Deputy Manager can manage users.')
  }
  return user
}

export { canManageRole }

// ── Reads ────────────────────────────────────────────────────

// Paginated (not a single unbounded select) — PostgREST silently caps an unpaginated
// query at 1000 rows, and this table passed that mark a while ago (1,150+ users as of
// 2026-10, after the real-roster + historical imports). An unpaginated query here
// doesn't error, it just quietly drops every row alphabetically past the 1000th —
// which is exactly how two real, already-created Team Leads (alphabetically late
// names) went missing from the admin list while "Add user" correctly still refused
// to recreate them (the unique-email constraint sees the whole table, not this
// query). Same class of bug as scripts/rematch-revenue.mjs's own pagination fix
// (CLAUDE.md §14) — fixed the same way, with a .range() page loop.
const LIST_USERS_PAGE_SIZE = 1000

export async function listUsers(): Promise<UserProfile[]> {
  const supabase = await getSupabaseServer()
  const all: UserProfile[] = []
  for (let from = 0; ; from += LIST_USERS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .order('name', { ascending: true })
      .order('id', { ascending: true }) // tiebreak so the sort is deterministic across pages (many users share a name)
      .range(from, from + LIST_USERS_PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    all.push(...((data ?? []) as UserProfile[]))
    if (!data || data.length < LIST_USERS_PAGE_SIZE) break
  }
  return all
}

// ── Tag validation ───────────────────────────────────────────

async function validateTags(tags: TagIds, selfId?: string): Promise<string | null> {
  const entries = (Object.keys(TAG_FIELDS) as TagField[])
    .map((field) => ({ field, id: tags[field] }))
    .filter((e): e is { field: TagField; id: string } => !!e.id)
  if (entries.length === 0) return null

  for (const { field, id } of entries) {
    if (selfId && id === selfId) return `A user can't be their own ${TAG_FIELDS[field].label}.`
  }

  const admin = getSupabaseAdmin()
  const { data, error } = await admin
    .from('users')
    .select('id, name, role, is_active')
    .in('id', entries.map((e) => e.id))
  if (error) return error.message

  for (const { field, id } of entries) {
    const target = data?.find((u) => u.id === id)
    const label = TAG_FIELDS[field].label
    if (!target) return `${label} not found.`
    if (!target.is_active) return `${label} "${target.name}" is deactivated.`
    if (!(TAG_FIELDS[field].roles as UserRole[]).includes(target.role as UserRole)) {
      return `${label} "${target.name}" has role ${target.role}, which can't be tagged as ${label}.`
    }
  }
  return null
}

export { validateTags }

// Team Lead to Cc on a frontline's account/password-reset email (Jamil, 2026-12-17): some
// agents have stopped using the portal and forgotten their login, so their Team Lead should
// know whenever credentials are (re)issued. Only ever applies to role='agent' — every other
// role's account email is unchanged. Returns null (no Cc) when there's no Team Lead set, or
// the Team Lead has no real, active login of their own to receive it.
export async function resolveFrontlineTeamLeadCc(role: string, teamLeaderId: string | null): Promise<string | null> {
  if (role !== 'agent' || !teamLeaderId) return null
  const admin = getSupabaseAdmin()
  const { data } = await admin
    .from('users')
    .select('email, is_active, account_status')
    .eq('id', teamLeaderId)
    .maybeSingle()
  if (!data || !data.is_active || data.account_status !== 'active') return null
  return data.email
}

function friendlyDbError(message: string, code?: string): string {
  if (code === '23505') {
    if (message.includes('emp_id')) return 'That Employee ID is already used by another user.'
    if (message.includes('email')) return 'That email is already used by another user.'
    return 'A user with these details already exists.'
  }
  return message
}

// ── Create ───────────────────────────────────────────────────

export async function createAccount(
  actor: AuthUser,
  v: NormalizedUserInput,
  tags: TagIds,
  accountStatus: AccountStatus = 'active'
): Promise<Result<{ id: string; tempPassword: string | null }>> {
  if (!canManageRole(actor.role, v.role)) {
    return { ok: false, error: `Only a Super Admin can create ${v.role} accounts.` }
  }

  const tlError = validateTeamLeaderRequired(v.role, tags.team_leader_id)
  if (tlError) return { ok: false, error: tlError }

  const tagError = await validateTags(tags)
  if (tagError) return { ok: false, error: tagError }

  const admin = getSupabaseAdmin()

  const { data: emailDup } = await admin.from('users').select('id').eq('email', v.email).limit(1)
  if (emailDup && emailDup.length > 0) return { ok: false, error: 'A user with this email already exists.' }
  if (v.emp_id) {
    const { data: empDup } = await admin.from('users').select('id').eq('emp_id', v.emp_id).limit(1)
    if (empDup && empDup.length > 0) return { ok: false, error: 'That Employee ID is already used by another user.' }
  }

  // profile_only: a data-matching row only — no Supabase Auth login, no
  // email, nothing to sign in with yet. §2 addendum (schema_020): the
  // system isn't ready for real staff to use it, so importing the real
  // roster shouldn't hand out "your account is ready" emails ahead of
  // that. Everything else about the row (team, CRM matching fields,
  // Team Leader requirement) is exactly as normal.
  if (accountStatus === 'profile_only') {
    const { data, error } = await admin
      .from('users')
      .insert({
        auth_id: null,
        name: v.name,
        email: v.email,
        emp_id: v.emp_id,
        role: v.role,
        team_name: v.team_name,
        site_name: v.site_name,
        joining_date: v.joining_date,
        employment_stage: v.employment_stage,
        ojt_start_date: v.ojt_start_date,
        ...tags,
        account_status: 'profile_only',
        must_change_password: false,
      })
      .select('id')
      .single()

    if (error || !data) return { ok: false, error: friendlyDbError(error?.message ?? 'Insert failed.', error?.code) }
    return { ok: true, id: data.id as string, tempPassword: null }
  }

  const tempPassword = generateTempPassword()
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: v.email,
    password: tempPassword,
    email_confirm: true,
  })
  if (authError || !authData.user) {
    const msg = authError?.message ?? ''
    if (msg.includes('already') && msg.includes('registered')) {
      return { ok: false, error: 'An account for this email already exists in the login system.' }
    }
    console.error('auth.admin.createUser failed:', msg)
    return { ok: false, error: 'Could not create the login account.' }
  }

  const { data, error } = await admin
    .from('users')
    .insert({
      auth_id: authData.user.id,
      name: v.name,
      email: v.email,
      emp_id: v.emp_id,
      role: v.role,
      team_name: v.team_name,
      site_name: v.site_name,
      joining_date: v.joining_date,
      employment_stage: v.employment_stage,
      ojt_start_date: v.ojt_start_date,
      ...tags,
      account_status: 'active',
      must_change_password: true,
    })
    .select('id')
    .single()

  if (error || !data) {
    // Don't leave an orphan login behind if the profile row failed.
    await admin.auth.admin.deleteUser(authData.user.id)
    return { ok: false, error: friendlyDbError(error?.message ?? 'Insert failed.', error?.code) }
  }

  return { ok: true, id: data.id as string, tempPassword }
}

// ── Activate (profile_only -> active) ───────────────────────
// Creates the Supabase Auth login a profile_only row never got at import
// time, and flips account_status. Everything else about the row (CRM
// matching fields, team, tags) is untouched — this only ever ADDS a login.
export async function activateAccount(
  actor: AuthUser,
  id: string
): Promise<Result<{ name: string; email: string; tempPassword: string; role: string; team_leader_id: string | null }>> {
  const admin = getSupabaseAdmin()
  const { data: target } = await admin
    .from('users')
    .select('name, email, role, account_status, team_leader_id')
    .eq('id', id)
    .single()
  if (!target) return { ok: false, error: 'User not found.' }
  if (target.account_status !== 'profile_only') return { ok: false, error: 'This account is already active.' }
  if (!canManageRole(actor.role, target.role as UserRole)) {
    return { ok: false, error: 'Only a Super Admin can activate privileged accounts.' }
  }

  const tempPassword = generateTempPassword()
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: target.email,
    password: tempPassword,
    email_confirm: true,
  })
  if (authError || !authData.user) {
    const msg = authError?.message ?? ''
    if (msg.includes('already') && msg.includes('registered')) {
      return { ok: false, error: 'An account for this email already exists in the login system.' }
    }
    console.error('auth.admin.createUser failed:', msg)
    return { ok: false, error: 'Could not create the login account.' }
  }

  const { error } = await admin
    .from('users')
    .update({ auth_id: authData.user.id, account_status: 'active', must_change_password: true })
    .eq('id', id)
  if (error) {
    await admin.auth.admin.deleteUser(authData.user.id)
    return { ok: false, error: friendlyDbError(error.message, error.code) }
  }

  return { ok: true, name: target.name, email: target.email, tempPassword, role: target.role, team_leader_id: target.team_leader_id }
}

// ── Update ───────────────────────────────────────────────────

const OJT_STAGES = new Set(['ojt', 're_training'])

/**
 * §7 (schema_038): OJT/re-training stage changes must always go through ojt_transition() (Certify / Re-Train /
 * Not Certify / Discontinue on /admin/ojt) so every one is logged — never a silent edit through the ordinary
 * Users form. That form may still change employment_stage FREELY once someone is already active / not_certified
 * / discontinued (e.g. discontinuing a long-tenured active agent, §9.5, has no other path and isn't OJT-related);
 * it is blocked only when the CURRENT stage is ojt/re_training, or the REQUESTED one is — i.e. entering or
 * leaving the OJT lifecycle. The stage select just echoing its own current value is not "a change" and is
 * always allowed. Exported and pure so the rule itself is unit-tested without a database.
 */
export function employmentStageChangeAllowed(beforeStage: string, requestedStage: string): boolean {
  if (requestedStage === beforeStage) return true
  return !OJT_STAGES.has(beforeStage) && !OJT_STAGES.has(requestedStage)
}

export async function updateAccount(
  actor: AuthUser,
  id: string,
  v: NormalizedUserInput,
  tags: TagIds
): Promise<Result<{ before: UserProfile; after: UserProfile }>> {
  const admin = getSupabaseAdmin()
  const { data: before, error: loadError } = await admin.from('users').select('*').eq('id', id).single()
  if (loadError || !before) return { ok: false, error: 'User not found.' }

  if (!employmentStageChangeAllowed(before.employment_stage, v.employment_stage)) {
    return { ok: false, error: 'OJT and re-training stage changes are made from OJT Management (/admin/ojt), not here — every change there is logged.' }
  }

  if (!canManageRole(actor.role, before.role as UserRole) || !canManageRole(actor.role, v.role)) {
    return { ok: false, error: 'Only a Super Admin can edit or assign privileged roles.' }
  }
  if (id === actor.profile.id && v.role !== before.role) {
    return { ok: false, error: "You can't change your own role." }
  }

  // Same rule as the database check: it only binds active agents, so a
  // deactivated leaver's record can still be edited without a Team Leader.
  if (before.is_active) {
    const tlError = validateTeamLeaderRequired(v.role, tags.team_leader_id)
    if (tlError) return { ok: false, error: tlError }
  }

  const tagError = await validateTags(tags, id)
  if (tagError) return { ok: false, error: tagError }

  // Email is the login and the CRM identity (§10) — intentionally not
  // editable here.
  const { data: after, error } = await admin
    .from('users')
    .update({
      name: v.name,
      emp_id: v.emp_id,
      role: v.role,
      team_name: v.team_name,
      site_name: v.site_name,
      joining_date: v.joining_date,
      employment_stage: v.employment_stage,
      ojt_start_date: v.ojt_start_date,
      ...tags,
    })
    .eq('id', id)
    .select('*')
    .single()

  if (error || !after) return { ok: false, error: friendlyDbError(error?.message ?? 'Update failed.', error?.code) }
  return { ok: true, before: before as UserProfile, after: after as UserProfile }
}

// ── Activate / deactivate ────────────────────────────────────

export async function setAccountActive(
  actor: AuthUser,
  id: string,
  active: boolean
): Promise<Result<{ before: boolean; stageChanged: boolean; beforeStage: string; afterStage: string }>> {
  if (id === actor.profile.id) return { ok: false, error: "You can't deactivate your own account." }

  const admin = getSupabaseAdmin()
  const { data: target } = await admin
    .from('users')
    .select('auth_id, role, is_active, team_leader_id, employment_stage')
    .eq('id', id)
    .single()
  if (!target) return { ok: false, error: 'User not found.' }
  if (!canManageRole(actor.role, target.role as UserRole)) {
    return { ok: false, error: 'Only a Super Admin can change privileged accounts.' }
  }
  // Checked before the login is un-banned below, so a rejection here
  // can't leave the login enabled while the profile stays inactive.
  if (active && target.role === 'agent' && !target.team_leader_id) {
    return { ok: false, error: 'This agent has no Team Leader. Edit them and assign one, then reactivate.' }
  }

  // Ban/unban the login too, so a deactivated user can't keep using a
  // still-valid session token.
  if (target.auth_id) {
    const { error: banError } = await admin.auth.admin.updateUserById(target.auth_id, {
      ban_duration: active ? 'none' : '876000h',
    })
    if (banError) return { ok: false, error: 'Could not update the login account.' }
  }

  // Deactivating someone now also discontinues them (Jamil, 2026-10-17) — without this, a
  // departed agent's row sat as employment_stage='active' forever (confirmed live: it never broke
  // a live number since every eligibility check already requires is_active too, but it left
  // agent_weekly_audit_target rows un-frozen by §9.5, which only fires on 'discontinued'). Skipped
  // for ojt/re_training (that lifecycle has its own Certify/Not Certify/Discontinue flow via OJT
  // Management, employmentStageChangeAllowed() blocks a direct edit anyway) and for a no-op
  // (already discontinued, or reactivating — reactivation never touches employment_stage, that's
  // a separate decision nobody asked for).
  const willDiscontinue = !active && !OJT_STAGES.has(target.employment_stage) && target.employment_stage !== 'discontinued'
  const update: { is_active: boolean; employment_stage?: string } = { is_active: active }
  if (willDiscontinue) update.employment_stage = 'discontinued'

  const { error } = await admin.from('users').update(update).eq('id', id)
  if (error) return { ok: false, error: error.message }
  return {
    ok: true,
    before: target.is_active,
    stageChanged: willDiscontinue,
    beforeStage: target.employment_stage,
    afterStage: willDiscontinue ? 'discontinued' : target.employment_stage,
  }
}

// ── Reset password ───────────────────────────────────────────

/**
 * The mechanical part only — issues a fresh temp password for an existing login and flags
 * must_change_password, no authorization check of any kind. Shared by the admin-triggered
 * resetAccountPassword() below (which DOES check canManageRole) and the self-service
 * "Forgot password?" flow (src/lib/auth/password-actions.ts), which has no "acting admin" at
 * all — a person resetting their own forgotten password isn't one role reaching into another's,
 * so canManageRole simply doesn't apply there. Each caller owns its own authorization story;
 * this just avoids duplicating the two actual writes.
 */
export async function issueNewTempPassword(userId: string, authId: string): Promise<Result<{ tempPassword: string }>> {
  const admin = getSupabaseAdmin()
  const tempPassword = generateTempPassword()
  const { error: pwError } = await admin.auth.admin.updateUserById(authId, { password: tempPassword })
  if (pwError) return { ok: false, error: 'Could not reset the password.' }

  const { error } = await admin.from('users').update({ must_change_password: true }).eq('id', userId)
  if (error) return { ok: false, error: error.message }

  return { ok: true, tempPassword }
}

export async function resetAccountPassword(
  actor: AuthUser,
  id: string
): Promise<Result<{ name: string; email: string; tempPassword: string; role: string; team_leader_id: string | null }>> {
  const admin = getSupabaseAdmin()
  const { data: target } = await admin
    .from('users')
    .select('auth_id, name, email, role, team_leader_id')
    .eq('id', id)
    .single()
  if (!target) return { ok: false, error: 'User not found.' }
  if (!target.auth_id) return { ok: false, error: 'This user has no login account.' }
  if (!canManageRole(actor.role, target.role as UserRole)) {
    return { ok: false, error: 'Only a Super Admin can reset privileged accounts.' }
  }

  const result = await issueNewTempPassword(id, target.auth_id)
  if (!result.ok) return result

  return {
    ok: true, name: target.name, email: target.email, tempPassword: result.tempPassword,
    role: target.role, team_leader_id: target.team_leader_id,
  }
}

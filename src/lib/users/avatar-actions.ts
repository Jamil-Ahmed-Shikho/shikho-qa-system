'use server'
// ============================================================
// SHIKHO QA SYSTEM — Self-serve profile photo (schema_149)
// Self-upload only, never set by an admin, and never mandatory —
// Jamil, 2026-12-17. The client already resizes/crops to a small
// square JPEG before calling this, so MAX_AVATAR_BYTES below is a
// sanity ceiling, not the normal case.
// ============================================================

import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'

const MAX_AVATAR_BYTES = 2 * 1024 * 1024 // 2 MB
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const ALL_EXTS = Object.values(ALLOWED_TYPES)

type Result = { ok: true; avatarUrl: string } | { ok: false; error: string }

export async function uploadAvatarAction(formData: FormData): Promise<Result> {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'You are not signed in.' }

  const file = formData.get('file')
  if (!(file instanceof File)) return { ok: false, error: 'No file received.' }
  const ext = ALLOWED_TYPES[file.type]
  if (!ext) return { ok: false, error: 'Please upload a JPEG, PNG or WebP image.' }
  if (file.size > MAX_AVATAR_BYTES) return { ok: false, error: 'That image is too large (max 2 MB).' }

  // Own-row update and storage write both go through the admin client: no user
  // has an UPDATE policy on `users` (password-actions.ts follows the same
  // pattern), and the 'avatars' bucket has no client-facing storage policy at
  // all — every write to it happens here, server-side, after this identity check.
  const admin = getSupabaseAdmin()
  const id = user.profile.id

  // Clear any previous photo stored under a different extension so switching
  // formats (e.g. re-uploading as PNG after a JPEG) doesn't leave an orphan.
  await admin.storage.from('avatars').remove(
    ALL_EXTS.filter((e) => e !== ext).map((e) => `${id}/avatar.${e}`)
  )

  const path = `${id}/avatar.${ext}`
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { error: upErr } = await admin.storage
    .from('avatars')
    .upload(path, bytes, { contentType: file.type, upsert: true })
  if (upErr) {
    console.error('avatar upload failed:', upErr.message)
    return { ok: false, error: 'Could not upload your photo. Please try again.' }
  }

  const { data: pub } = admin.storage.from('avatars').getPublicUrl(path)
  // Cache-bust: the path is stable (one per user), so without this the
  // browser/CDN would keep serving the old image at the same URL.
  const avatarUrl = `${pub.publicUrl}?v=${Date.now()}`

  const { error: dbErr } = await admin.from('users').update({ avatar_url: avatarUrl }).eq('id', id)
  if (dbErr) {
    console.error('avatar_url save failed:', dbErr.message)
    return { ok: false, error: 'Photo uploaded, but could not save it to your profile. Please try again.' }
  }

  await writeAuditLogs([{
    actor_id: id, action: 'user.avatar_updated', table_name: 'users', record_id: id, after_data: { path },
  }])
  return { ok: true, avatarUrl }
}

export async function removeAvatarAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'You are not signed in.' }

  const admin = getSupabaseAdmin()
  const id = user.profile.id
  await admin.storage.from('avatars').remove(ALL_EXTS.map((e) => `${id}/avatar.${e}`))

  const { error } = await admin.from('users').update({ avatar_url: null }).eq('id', id)
  if (error) return { ok: false, error: 'Could not remove your photo. Please try again.' }

  await writeAuditLogs([{ actor_id: id, action: 'user.avatar_removed', table_name: 'users', record_id: id }])
  return { ok: true }
}

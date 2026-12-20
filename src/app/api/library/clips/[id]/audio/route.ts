import { NextRequest } from 'next/server'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { streamSlice } from '@/lib/library/audio'
import { daysLeft } from '@/lib/library/rules'

export const maxDuration = 60

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Plays one library clip: only the marked part of the recording is ever sent.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getAuthUser()
  if (!user) return new Response('Not signed in.', { status: 401 })
  if (!UUID_RE.test(id)) return new Response('Not found.', { status: 404 })

  // Service role: the table has no read policy, so the filename never reaches a browser.
  const db = getSupabaseAdmin()
  const { data: clip } = await db
    .from('library_clips')
    .select('recording_file, bytes_per_second, data_offset, start_seconds, end_seconds, call_started_at, removed_at, missing_since')
    .eq('id', id)
    .maybeSingle()
  if (!clip || clip.removed_at || clip.missing_since || daysLeft(clip.call_started_at) === 0) {
    return new Response('This clip is no longer in the library.', { status: 404 })
  }

  const bps = clip.bytes_per_second
  // 576-byte steps are whole MP3 frames at these recordings' bitrate.
  const first = clip.data_offset + Math.floor((clip.start_seconds * bps) / 576) * 576
  const last = clip.data_offset + Math.ceil((clip.end_seconds * bps) / 576) * 576 - 1
  const res = await streamSlice(clip.recording_file, first, last, req.headers.get('range'), req.signal)
  if (res === 'missing') {
    await db.from('library_clips').update({ missing_since: new Date().toISOString() }).eq('id', id)
    return new Response('The CRM no longer has this recording.', { status: 404 })
  }
  return res
}

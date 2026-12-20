// Call Library audio (server only): a signed link for a coach to hear a whole
// call while marking it, and the byte-range slice that plays one clip.
import { createHmac, timingSafeEqual } from 'crypto'
import { recordingBaseUrl, isRecordingFilename } from '@/lib/crm/recording'
import { mp3Layout } from './rules'

function sign(value: string): string {
  return createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`library:${value}`).digest('base64url')
}

export function sourceUrl(file: string): string {
  const exp = Date.now() + 2 * 3600_000
  return `/api/library/source?f=${encodeURIComponent(file)}&exp=${exp}&sig=${sign(`${file}|${exp}`)}`
}

export function validSource(file: string, exp: string, sig: string): boolean {
  if (!(Number(exp) > Date.now())) return false
  const want = Buffer.from(sign(`${file}|${exp}`))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}

async function fetchRange(file: string, from: number, to: number, signal?: AbortSignal): Promise<Response | null> {
  const base = recordingBaseUrl()
  if (!base || !isRecordingFilename(file)) return null
  const headers: Record<string, string> = { Range: `bytes=${from}-${to}`, 'X-Log-Ref-Id': `shikho-qa-server-${Date.now()}` }
  if (process.env.CRM_RECORDING_AUTH?.trim().toLowerCase() === 'bearer') headers.Authorization = `Bearer ${process.env.CRM_BEARER_TOKEN}`
  const href = base.href.endsWith('/') ? base.href : `${base.href}/`
  const timeout = AbortSignal.timeout(20_000)
  return fetch(new URL(encodeURIComponent(file), href), { headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
}

/** Reads the start of a recording to learn how to cut it. 'missing' = the CRM no longer has it. */
export async function inspectRecording(file: string): Promise<{ bytesPerSecond: number; dataOffset: number; seconds: number } | 'missing' | 'unsupported' | 'unreachable'> {
  try {
    const res = await fetchRange(file, 0, 8191)
    if (!res) return 'unreachable'
    if (res.status === 404) return 'missing'
    if (res.status !== 206) return 'unreachable'
    const total = Number(res.headers.get('content-range')?.split('/')[1])
    const layout = mp3Layout(new Uint8Array(await res.arrayBuffer()))
    if (!layout || !total) return 'unsupported'
    return { ...layout, seconds: Math.floor((total - layout.dataOffset) / layout.bytesPerSecond) }
  } catch {
    return 'unreachable'
  }
}

/**
 * Serves bytes [first, last] of the recording as if they were a whole file,
 * honouring the browser's own Range within it. The listener never receives
 * anything outside the clip.
 */
export async function streamSlice(file: string, first: number, last: number, rangeHeader: string | null, signal: AbortSignal): Promise<Response | 'missing'> {
  const size = last - first + 1
  let from = 0
  let to = size - 1
  const m = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/)
  if (m && (m[1] || m[2])) {
    if (!m[1]) from = Math.max(0, size - Number(m[2]))
    else { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])) }
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  }
  try {
    const res = await fetchRange(file, first + from, first + to, signal)
    if (!res) return new Response('Recording playback is not configured.', { status: 503 })
    if (res.status === 404) return 'missing'
    // Anything but a partial answer would mean sending the whole call.
    if (res.status !== 206) { await res.body?.cancel(); return new Response('The recording server returned an error.', { status: 502 }) }
    const got = Number(res.headers.get('content-length')) || to - from + 1
    const headers = new Headers({
      'content-type': 'audio/mpeg',
      'accept-ranges': 'bytes',
      'content-length': String(got),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    })
    if (m) headers.set('content-range', `bytes ${from}-${from + got - 1}/${size}`)
    return new Response(res.body, { status: m ? 206 : 200, headers })
  } catch {
    return new Response(null, { status: signal.aborted ? 499 : 504 })
  }
}

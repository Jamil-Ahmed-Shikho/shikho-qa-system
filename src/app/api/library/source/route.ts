import { NextRequest } from 'next/server'
import { getAuthUser } from '@/lib/auth/auth.service'
import { streamRecording } from '@/lib/crm/recording'
import { validSource } from '@/lib/library/audio'
import { COACH_ROLES } from '@/lib/library/rules'

export const maxDuration = 60

// The whole call, for a coach marking a clip. The link is signed by the add page.
export async function GET(req: NextRequest) {
  const user = await getAuthUser()
  if (!user || !COACH_ROLES.includes(user.role)) return new Response('Not allowed.', { status: 403 })
  const q = req.nextUrl.searchParams
  const file = q.get('f') ?? ''
  if (!validSource(file, q.get('exp') ?? '', q.get('sig') ?? '')) return new Response('This link has expired — reload the page.', { status: 403 })
  return streamRecording(file, req.headers.get('range'), req.signal)
}

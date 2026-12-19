import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { generateScheduledQuizzes, syncScheduleCalendar } from '@/lib/quiz/schedules'

// Weekly quiz schedules (schema_152). Runs at 18:00 UTC = 00:00 Bangladesh and tops up the next
// 7 days. The middleware lets /api/cron/* through, so this handler is the only gate (fails closed).
export const maxDuration = 300
export const dynamic = 'force-dynamic'

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  try {
    const result = await generateScheduledQuizzes()
    if (result.problems.length > 0) console.error('Quiz schedule problems', result.problems)
    await syncScheduleCalendar(result)
    return NextResponse.json({ created: result.created.length, cancelled: result.cancelled.length, problems: result.problems })
  } catch (err) {
    console.error('Quiz schedule run failed:', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed.' }, { status: 500 })
  }
}

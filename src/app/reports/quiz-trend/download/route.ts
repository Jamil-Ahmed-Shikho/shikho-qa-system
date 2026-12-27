import { NextResponse, type NextRequest } from 'next/server'
import { getAuthUser } from '@/lib/auth/auth.service'
import { filterRows, toCsv, trendRange, type TrendParams } from '@/lib/quiz/trend'
import { loadTrendRows } from '@/lib/quiz/trend.service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  if (!(await getAuthUser())) return new NextResponse('Please sign in.', { status: 401 })
  const params = Object.fromEntries(request.nextUrl.searchParams) as TrendParams
  const range = trendRange(params)
  const rows = await loadTrendRows(range.from, range.to)
  if (!rows) return new NextResponse('You do not have access to this download.', { status: 403 })
  return new NextResponse(toCsv(filterRows(rows, params)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="quiz-results_${range.from}_to_${range.to}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}

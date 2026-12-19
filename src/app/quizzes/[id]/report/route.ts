import { NextRequest, NextResponse } from 'next/server'
import { loadQuizDay } from '@/lib/quiz/report.service'

// Old per-quiz report address. Reports are one per day (all of that day's quizzes together).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const date = /^[0-9a-f-]{36}$/i.test(id) ? await loadQuizDay(id) : null
  return NextResponse.redirect(new URL(date ? `/quizzes/day/${date}` : '/quizzes', req.url))
}

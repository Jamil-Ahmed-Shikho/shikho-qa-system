import { BackLink } from '@/components/common/BackLink'
import { ScheduleManager } from '@/components/quiz/ScheduleManager'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadQuestions } from '@/lib/quiz/quiz.service'
import { getSupabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300 // saving a schedule also sends the calendar invites

export default async function SchedulesPage() {
  const supabase = await getSupabaseServer()
  const [schedules, upcoming, approved] = await Promise.all([
    supabase.from('quiz_schedules').select('*').order('active', { ascending: false }).order('start_time'),
    supabase.from('quizzes').select('id, title, status, window_start').not('schedule_id', 'is', null).gt('window_end', new Date().toISOString()).order('window_start').limit(100),
    loadQuestions('approved'),
  ])
  if (schedules.error) throw new Error(schedules.error.message)
  if (upcoming.error) throw new Error(upcoming.error.message)

  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Weekly quiz schedule</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 18px', maxWidth: '660px' }}>
        Set it once. The next 7 days of quizzes are created and published for you, holidays are skipped, and the least recently used approved questions are picked first.
      </p>
      <ScheduleManager
        schedules={schedules.data.map((s) => ({
          id: s.id as string, active: s.active as boolean,
          name: s.name as string, language: s.language as 'bn' | 'en', teamNames: s.team_names as string[], siteNames: s.site_names as string[],
          weekdays: s.weekdays as number[], startTime: (s.start_time as string).slice(0, 5), openMinutes: s.open_minutes as number,
          durationMinutes: Math.round((s.duration_seconds as number) / 60), questionCount: s.question_count as number,
          topics: s.topics as string[], includeOjt: s.include_ojt as boolean, sendInvites: s.send_invites as boolean,
        }))}
        upcoming={upcoming.data.map((q) => ({ id: q.id as string, title: q.title as string, status: q.status as string, when: formatDhakaDateTime(q.window_start as string) }))}
        questions={approved.map((q) => ({ language: q.language, topic: q.topic }))}
      />
    </div>
  )
}

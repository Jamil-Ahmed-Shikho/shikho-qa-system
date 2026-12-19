'use server'
// Weekly quiz schedules — { ok, error } results, never throw.
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseServer } from '@/lib/supabase/server'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { overlaps, validateSchedule, type ScheduleInput, type ScheduleProblem } from './schedule-types'
import { generateScheduledQuizzes, removeUpcomingScheduleQuizzes, syncScheduleCalendar } from './schedules'

type Fail = { ok: false; error: string }
type Done = { ok: true; created: number; problems: ScheduleProblem[] }

async function requireManager() {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'Please sign in again.' } as Fail
  const supabase = await getSupabaseServer()
  const { data } = await supabase.rpc('can_manage_quizzes')
  if (data !== true) return { ok: false, error: 'You don\'t have access to manage quizzes.' } as Fail
  return { user, supabase }
}

async function generate(): Promise<Done> {
  const g = await generateScheduledQuizzes()
  after(() => syncScheduleCalendar(g))
  return { ok: true, created: g.created.length, problems: g.problems }
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.')

export async function saveScheduleAction(input: ScheduleInput): Promise<Done | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  const bad = validateSchedule(input)
  if (bad) return { ok: false, error: bad }

  const { data: others, error: oErr } = await g.supabase.from('quiz_schedules').select('id, name, team_names, site_names, weekdays').eq('active', true)
  if (oErr) return { ok: false, error: oErr.message }
  const clash = (others ?? []).find((o) => o.id !== input.id && overlaps(input, { teamNames: o.team_names, siteNames: o.site_names, weekdays: o.weekdays }))
  if (clash) return { ok: false, error: `"${clash.name}" already covers some of these teams on the same days. Change the teams or days, or pause that schedule.` }

  const row = {
    name: input.name.trim(), language: input.language, team_names: input.teamNames, site_names: input.siteNames,
    weekdays: input.weekdays, start_time: input.startTime, open_minutes: input.openMinutes,
    duration_seconds: input.durationMinutes * 60, question_count: input.questionCount, topics: input.topics,
    include_ojt: input.includeOjt, send_invites: input.sendInvites, active: true,
  }
  try {
    let id = input.id
    if (id) {
      const { error } = await g.supabase.from('quiz_schedules').update({ ...row, created_by: g.user.profile.id }).eq('id', id)
      if (error) return { ok: false, error: error.message }
      await removeUpcomingScheduleQuizzes(id, g.user.profile.id)
    } else {
      const { data, error } = await g.supabase.from('quiz_schedules').insert({ ...row, created_by: g.user.profile.id }).select('id').single()
      if (error || !data) return { ok: false, error: error?.message ?? 'Could not save.' }
      id = data.id as string
    }
    await writeAuditLogs([{ actor_id: g.user.profile.id, action: input.id ? 'quiz.schedule_updated' : 'quiz.schedule_created', table_name: 'quiz_schedules', record_id: id!, after_data: row }])
    const done = await generate()
    revalidatePath('/quizzes')
    return done
  } catch (err) { return { ok: false, error: message(err) } }
}

export async function pauseScheduleAction(id: string): Promise<{ ok: true; removed: number } | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  try {
    const { error } = await g.supabase.from('quiz_schedules').update({ active: false }).eq('id', id)
    if (error) return { ok: false, error: error.message }
    const removed = await removeUpcomingScheduleQuizzes(id, g.user.profile.id)
    await writeAuditLogs([{ actor_id: g.user.profile.id, action: 'quiz.schedule_paused', table_name: 'quiz_schedules', record_id: id, after_data: { removed } }])
    revalidatePath('/quizzes')
    return { ok: true, removed }
  } catch (err) { return { ok: false, error: message(err) } }
}

export async function createScheduledNowAction(): Promise<Done | Fail> {
  const g = await requireManager()
  if ('ok' in g) return g
  try {
    const done = await generate()
    revalidatePath('/quizzes')
    return done
  } catch (err) { return { ok: false, error: message(err) } }
}

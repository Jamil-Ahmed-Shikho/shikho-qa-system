// Weekly quiz schedules (schema_152) — pure types and checks, safe for client code.
export const WEEKDAYS = [
  { dow: 6, label: 'Sat' }, { dow: 0, label: 'Sun' }, { dow: 1, label: 'Mon' }, { dow: 2, label: 'Tue' },
  { dow: 3, label: 'Wed' }, { dow: 4, label: 'Thu' }, { dow: 5, label: 'Fri' },
] as const

export interface ScheduleInput {
  id?: string
  name: string
  language: 'bn' | 'en'
  teamNames: string[]
  siteNames: string[]
  weekdays: number[]
  startTime: string // HH:MM, Dhaka
  openMinutes: number
  durationMinutes: number
  questionCount: number
  topics: string[]
  includeOjt: boolean
  sendInvites: boolean
}

export interface ScheduleProblem { schedule: string; date: string; problem: string }

export const EMPTY_SCHEDULE: ScheduleInput = {
  name: '', language: 'bn', teamNames: [], siteNames: [], weekdays: [6, 0, 1, 2, 3, 4], startTime: '10:00',
  openMinutes: 30, durationMinutes: 5, questionCount: 5, topics: [], includeOjt: false, sendInvites: true,
}

const int = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max

export function validateSchedule(s: ScheduleInput): string | null {
  const name = s.name.trim()
  if (name.length < 2 || name.length > 80) return 'Give the schedule a name (2–80 characters).'
  if (s.teamNames.length === 0) return 'Tick at least one team.'
  if (s.weekdays.length === 0) return 'Tick at least one day.'
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.startTime)) return 'Choose a start time.'
  if (!int(s.openMinutes, 5, 720)) return 'The quiz should stay open for 5 to 720 minutes.'
  if (!int(s.durationMinutes, 1, 60)) return 'Time per agent should be 1 to 60 minutes.'
  if (!int(s.questionCount, 1, 50)) return 'Questions per agent should be 1 to 50.'
  return null
}

/** Two active schedules must not give the same people two quizzes on one day. */
export function overlaps(a: Pick<ScheduleInput, 'teamNames' | 'siteNames' | 'weekdays'>, b: Pick<ScheduleInput, 'teamNames' | 'siteNames' | 'weekdays'>): boolean {
  const share = <T,>(x: T[], y: T[]) => x.some((v) => y.includes(v))
  const sites = a.siteNames.length === 0 || b.siteNames.length === 0 || share(a.siteNames, b.siteNames)
  return share(a.teamNames, b.teamNames) && share(a.weekdays, b.weekdays) && sites
}

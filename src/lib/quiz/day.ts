// Pure rules for one day's attendance. An agent counts once per day: attended if they finished any
// of that day's quizzes, otherwise the most hopeful of the remaining states.

export type DayState = 'attended' | 'taking' | 'not_yet' | 'not_open' | 'absent'

export const STATE_LABEL: Record<DayState, string> = {
  attended: 'Attended',
  taking: 'Taking it now',
  not_yet: 'Not yet',
  not_open: 'Quiz not open yet',
  absent: 'Absent',
}
const PRIORITY: DayState[] = ['attended', 'taking', 'not_yet', 'not_open', 'absent']

export type DayRow = {
  agent_id: string
  name: string
  channel: string
  tl_id: string | null
  tl: string
  quiz_id: string
  state: DayState
  score: number | null
  total: number | null
  pct: number | null
  seconds: number | null
}

export type DayQuiz = { id: string; title: string; starts: string; closes: string; open: boolean }
export type DayData = { quizzes: DayQuiz[]; rows: DayRow[] }

export type DayPerson = {
  agentId: string
  name: string
  tl: string
  tlKey: string
  state: DayState
  pct: number | null
  correct: number | null
  total: number | null
  seconds: number | null
}

export function dayPeople(rows: DayRow[]): DayPerson[] {
  const map = new Map<string, DayRow[]>()
  for (const r of rows) map.set(r.agent_id, [...(map.get(r.agent_id) ?? []), r])
  return [...map.values()]
    .map((list) => {
      const done = list.filter((r) => r.state === 'attended')
      const first = list[0]!
      const sum = (pick: (r: DayRow) => number | null) => done.reduce((a, r) => a + Number(pick(r) ?? 0), 0)
      return {
        agentId: first.agent_id,
        name: first.name,
        tl: first.tl,
        tlKey: first.tl_id ?? 'none',
        state: PRIORITY.find((s) => list.some((r) => r.state === s))!,
        pct: done.length ? sum((r) => r.pct) / done.length : null,
        correct: done.length ? sum((r) => r.score) : null,
        total: done.length ? sum((r) => r.total) : null,
        seconds: done.length ? sum((r) => r.seconds) : null,
      }
    })
    // Attended first (best score on top), then the people to chase.
    .sort((a, b) => PRIORITY.indexOf(a.state) - PRIORITY.indexOf(b.state) || (b.pct ?? 0) - (a.pct ?? 0) || a.name.localeCompare(b.name))
}

export function daySummary(people: DayPerson[]) {
  const attended = people.filter((p) => p.state === 'attended')
  const missing = people.filter((p) => p.state !== 'attended')
  return {
    total: people.length,
    attended: attended.length,
    missing,
    average: attended.length ? attended.reduce((a, p) => a + p.pct!, 0) / attended.length : null,
  }
}

export function dhakaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(now)
}

// Pure rules for the quiz trend page and the raw data download. An agent counts once per day
// (the same rule as the daily report): attended if they finished any of that day's quizzes.

export type TrendRow = {
  day: string
  quiz: string
  start: string
  agent_id: string
  name: string
  emp_id: string | null
  channel: string
  tl_id: string | null
  tl: string
  attended: boolean
  score: number | null
  total: number | null
  pct: number | null
  seconds: number | null
}

export type Metric = 'all' | 'attended' | 'attendance'
export const METRIC_LABEL: Record<Metric, string> = {
  all: 'Score (missed = 0)',
  attended: 'Score of those who attended',
  attendance: 'Attendance',
}
export type GroupBy = 'tl' | 'channel'

export type DayStat = { people: number; attendedCount: number; attendance: number; attended: number | null; all: number }

type AgentDay = { day: string; agent_id: string; channel: string; tl: string; tlKey: string; attended: boolean; pct: number | null }

export function agentDays(rows: TrendRow[]): AgentDay[] {
  const map = new Map<string, { row: TrendRow; scores: number[] }>()
  for (const r of rows) {
    const key = `${r.day}|${r.agent_id}`
    const entry = map.get(key) ?? { row: r, scores: [] }
    if (r.attended) entry.scores.push(Number(r.pct ?? 0))
    map.set(key, entry)
  }
  return [...map.values()].map(({ row, scores }) => ({
    day: row.day,
    agent_id: row.agent_id,
    channel: row.channel,
    tl: row.tl,
    tlKey: row.tl_id ?? 'none',
    attended: scores.length > 0,
    pct: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
  }))
}

function stat(list: AgentDay[]): DayStat {
  const present = list.filter((a) => a.attended)
  const sum = present.reduce((a, b) => a + (b.pct ?? 0), 0)
  return {
    people: list.length,
    attendedCount: present.length,
    attendance: list.length ? (100 * present.length) / list.length : 0,
    attended: present.length ? sum / present.length : null,
    all: list.length ? sum / list.length : 0,
  }
}

export function byDay(list: AgentDay[]): Map<string, DayStat> {
  const days = new Map<string, AgentDay[]>()
  for (const a of list) days.set(a.day, [...(days.get(a.day) ?? []), a])
  return new Map([...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, l]) => [d, stat(l)]))
}

/** Later half of the days minus the earlier half (a middle day is ignored). Null with under 2 days. */
export function change(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null)
  if (known.length < 2) return null
  const half = Math.floor(known.length / 2)
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  return mean(known.slice(-half)) - mean(known.slice(0, half))
}

export const TREND_FLAT = 2
export function direction(delta: number | null): 'up' | 'down' | 'flat' | null {
  if (delta === null) return null
  return delta > TREND_FLAT ? 'up' : delta < -TREND_FLAT ? 'down' : 'flat'
}

export type GroupTrend = { key: string; label: string; days: Map<string, DayStat>; people: number; delta: number | null }

export function groupTrends(list: AgentDay[], by: GroupBy, metric: Metric, days: string[]): GroupTrend[] {
  const groups = new Map<string, { label: string; items: AgentDay[] }>()
  for (const a of list) {
    const key = by === 'tl' ? a.tlKey : a.channel
    const g = groups.get(key) ?? { label: by === 'tl' ? a.tl : a.channel, items: [] }
    g.items.push(a)
    groups.set(key, g)
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const stats = byDay(g.items)
      return {
        key,
        label: g.label,
        days: stats,
        people: new Set(g.items.map((i) => i.agent_id)).size,
        delta: change(days.map((d) => stats.get(d)?.[metric] ?? null)),
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  // A name starting with = + - @ would run as a formula in Excel.
  if (typeof value === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: TrendRow[]): string {
  const header = ['Date', 'Quiz', 'Start time', 'Agent', 'Employee ID', 'Team / site', 'Team Lead', 'Status', 'Correct', 'Questions', 'Score %', 'Time (seconds)']
  const lines = rows.map((r) => [r.day, r.quiz, r.start, r.name, r.emp_id, r.channel, r.tl, r.attended ? 'Attended' : 'Absent', r.score, r.total, r.pct, r.seconds])
  // The BOM makes Excel read Bangla quiz titles correctly.
  return '﻿' + [header, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')
}

export const RANGE_PRESETS = [7, 14, 30] as const
export const DEFAULT_DAYS = 14
const MAX_SPAN_DAYS = 92

export type TrendParams = { from?: string; to?: string; days?: string; channel?: string; tl?: string; by?: string; metric?: string }

function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
}

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

/** Custom from/to when both are given, otherwise the last N days up to today (Dhaka). */
export function trendRange(p: TrendParams, now: Date = new Date()): { from: string; to: string; preset: number | null } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(now)
  if (isDate(p.from) && isDate(p.to)) {
    const [a, b] = p.from <= p.to ? [p.from, p.to] : [p.to, p.from]
    const earliest = addDays(b, -MAX_SPAN_DAYS)
    return { from: a < earliest ? earliest : a, to: b, preset: null }
  }
  const preset = RANGE_PRESETS.find((n) => String(n) === p.days) ?? DEFAULT_DAYS
  return { from: addDays(today, -(preset - 1)), to: today, preset }
}

export function filterRows(rows: TrendRow[], p: TrendParams): TrendRow[] {
  return rows.filter((r) => (!p.channel || r.channel === p.channel) && (!p.tl || (r.tl_id ?? 'none') === p.tl))
}

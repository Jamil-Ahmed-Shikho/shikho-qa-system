// ============================================================
// Daily Quiz — badges and leaderboard ranking (schema_142). Pure: safe in client components.
// ============================================================

export interface BadgeBand {
  min_percent: number
  label: string
  color: string
  show_on_leaderboard: boolean
}

export interface LeaderboardRow {
  agent_id: string
  agent_name: string
  site_name: string | null
  team_name: string | null
  team_leader_id: string | null
  team_leader_name: string | null
  quizzes_total: number
  quizzes_taken: number
  avg_percent: number
  avg_seconds: number
  is_me: boolean
}

export type LeaderboardPeriod = 'today' | 'week' | 'month'
export const PERIODS: { value: LeaderboardPeriod; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
]

export function parsePeriod(v: string | undefined): LeaderboardPeriod {
  return v === 'week' || v === 'month' ? v : 'today'
}

/** The highest band whose starting score is at or below the percentage. */
export function badgeFor(bands: BadgeBand[], percent: number): BadgeBand | null {
  const sorted = [...bands].sort((a, b) => b.min_percent - a.min_percent)
  return sorted.find((b) => percent >= b.min_percent) ?? null
}

export interface RankedRow extends LeaderboardRow {
  rank: number
}

/** Standard competition ranking over already-ordered rows: equal score AND equal speed share a rank. */
export function rankRows(rows: LeaderboardRow[]): RankedRow[] {
  const sorted = [...rows].sort((a, b) => b.avg_percent - a.avg_percent || a.avg_seconds - b.avg_seconds || a.agent_name.localeCompare(b.agent_name))
  return sorted.map((r, i) => {
    const prev = sorted[i - 1]
    const same = prev && prev.avg_percent === r.avg_percent && prev.avg_seconds === r.avg_seconds
    return { ...r, rank: same ? 0 : i + 1 }
  }).reduce<RankedRow[]>((acc, r) => {
    acc.push({ ...r, rank: r.rank === 0 ? acc[acc.length - 1].rank : r.rank })
    return acc
  }, [])
}

export function formatAvgTime(seconds: number): string {
  if (seconds >= 100000) return '—'
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export interface BandInput {
  minPercent: number
  label: string
  color: string
  showOnLeaderboard: boolean
}

export function validateBands(bands: BandInput[]): string | null {
  if (bands.length < 1 || bands.length > 12) return 'Give between 1 and 12 badges.'
  for (const b of bands) {
    if (!b.label.trim()) return 'Each badge needs a name.'
    if (b.label.trim().length > 60) return 'A badge name can be at most 60 characters.'
    if (!Number.isFinite(b.minPercent) || b.minPercent < 0 || b.minPercent > 100) return 'Each starting score must be between 0 and 100.'
    if (!/^#[0-9A-Fa-f]{6}$/.test(b.color)) return 'Each badge needs a colour.'
  }
  if (!bands.some((b) => b.minPercent === 0)) return 'One badge must start at 0 so every score gets a badge.'
  if (new Set(bands.map((b) => b.minPercent)).size !== bands.length) return 'Two badges can\'t start at the same score.'
  return null
}

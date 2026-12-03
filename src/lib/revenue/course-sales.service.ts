// ============================================================
// SHIKHO SALES EXCELLENCE PORTAL — Course-wise Sales Report (schema_125)
//
// The database (course_sales_report(), SECURITY DEFINER) does the real
// access-control work and returns rows pre-aggregated at the finest grain
// this report ever needs: (team, site, agent, course, purchase_type). One
// scoped call; every table on the page (course-wise, purchase-type-wise)
// and every filter (team/site/agent) is just a different client-side
// rollup of that one result set — pure, unit-testable, no extra round
// trips. Same "one scoped source of truth, several rollups" shape
// src/lib/manager/rollup.ts already uses.
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'
import { dhakaDateEndUtc, dhakaDateStartUtc, periodRange, type Period } from '@/lib/dates/sales-week'

export function isMissingCourseSalesSchema(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err)
  return /course_sales_report/i.test(m) && /(does not exist|schema cache|could not find)/i.test(m)
}

// This report also offers a "Today" view (Jamil's own ask) that the shared
// PERIOD_OPTIONS elsewhere in the app doesn't have — added here, local to
// this report, rather than widening that shared constant for every other
// report's dropdown too (§14's "don't widen a shared helper for one
// caller" lesson, applied to a UI constant instead of a DB function).
export type CoursePeriod = 'today' | Period

export const COURSE_PERIOD_OPTIONS: { value: CoursePeriod; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This sales week' },
  { value: 'last_week', label: 'Last sales week' },
  { value: 'last_30', label: 'Last 30 days' },
]

export function parseCoursePeriod(raw: string | undefined): CoursePeriod {
  return COURSE_PERIOD_OPTIONS.some((p) => p.value === raw) ? (raw as CoursePeriod) : 'this_week'
}

export function coursePeriodRange(period: CoursePeriod, now: Date = new Date()): { from: Date; to: Date } {
  if (period === 'today') {
    const todayDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(now)
    return { from: dhakaDateStartUtc(todayDhaka), to: dhakaDateEndUtc(todayDhaka) }
  }
  return periodRange(period, now)
}

export interface CourseSalesRow {
  teamName: string
  siteName: string
  teamLeaderId: string | null
  teamLeaderName: string
  agentId: string
  agentName: string
  courseName: string
  purchaseType: string
  saleCount: number
  revenueUsd: number
}

export async function loadCourseSalesRows(from: Date, to: Date, view: 'mine' | 'team'): Promise<CourseSalesRow[]> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.rpc('course_sales_report', {
    p_from: from.toISOString(), p_to: to.toISOString(), p_view: view,
  })
  if (error) throw new Error(`Could not load the course sales report: ${error.message}`)
  return (data ?? []).map((r: {
    team_name: string; site_name: string; team_leader_id: string | null; team_leader_name: string
    agent_id: string; agent_name: string
    course_name: string; purchase_type: string; sale_count: number; revenue_usd: number
  }) => ({
    teamName: r.team_name, siteName: r.site_name, teamLeaderId: r.team_leader_id, teamLeaderName: r.team_leader_name,
    agentId: r.agent_id, agentName: r.agent_name,
    courseName: r.course_name, purchaseType: r.purchase_type, saleCount: r.sale_count, revenueUsd: r.revenue_usd,
  }))
}

export interface CourseSalesFilters {
  team: string | null
  site: string | null
  teamLeaderId: string | null
  agentId: string | null
}

/** Pure — the rows already carry everything a filter needs, no re-fetch. */
export function filterRows(rows: CourseSalesRow[], filters: CourseSalesFilters): CourseSalesRow[] {
  return rows.filter((r) =>
    (!filters.team || r.teamName === filters.team) &&
    (!filters.site || r.siteName === filters.site) &&
    (!filters.teamLeaderId || r.teamLeaderId === filters.teamLeaderId) &&
    (!filters.agentId || r.agentId === filters.agentId)
  )
}

/** Distinct (id, name) agents in the (role-scoped) result set — the Agent dropdown's own options, so it never offers someone the viewer can't actually see. */
export function distinctAgents(rows: CourseSalesRow[]): { id: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const r of rows) if (!seen.has(r.agentId)) seen.set(r.agentId, r.agentName)
  return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Distinct (id, name) Team Leaders in the (role-scoped) result set — same "only offer what the viewer can actually see" rule as distinctAgents. */
export function distinctTeamLeaders(rows: CourseSalesRow[]): { id: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const r of rows) if (r.teamLeaderId && !seen.has(r.teamLeaderId)) seen.set(r.teamLeaderId, r.teamLeaderName)
  return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}

export function distinctTeams(rows: CourseSalesRow[]): string[] {
  return [...new Set(rows.map((r) => r.teamName))].sort()
}

export function distinctSites(rows: CourseSalesRow[]): string[] {
  return [...new Set(rows.map((r) => r.siteName))].sort()
}

export interface BreakdownRow {
  key: string
  saleCount: number
  revenueUsd: number
  pctOfCount: number | null
  pctOfRevenue: number | null
}

/** One table's worth of rows: group filtered rows by `keyOf`, sum, and work out each group's share of the WHOLE filtered set — not the unfiltered period, so "% of total" always matches what's actually on screen. Sorted by revenue, most first. */
export function aggregateBy(rows: CourseSalesRow[], keyOf: (r: CourseSalesRow) => string): BreakdownRow[] {
  const totalCount = rows.reduce((a, r) => a + r.saleCount, 0)
  const totalRevenue = rows.reduce((a, r) => a + r.revenueUsd, 0)
  const groups = new Map<string, { saleCount: number; revenueUsd: number }>()
  for (const r of rows) {
    const k = keyOf(r)
    const g = groups.get(k) ?? { saleCount: 0, revenueUsd: 0 }
    g.saleCount += r.saleCount
    g.revenueUsd += r.revenueUsd
    groups.set(k, g)
  }
  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      saleCount: g.saleCount,
      revenueUsd: Math.round(g.revenueUsd * 100) / 100,
      pctOfCount: totalCount > 0 ? Math.round((g.saleCount / totalCount) * 1000) / 10 : null,
      pctOfRevenue: totalRevenue > 0 ? Math.round((g.revenueUsd / totalRevenue) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.revenueUsd - a.revenueUsd)
}

export function totalsOf(rows: CourseSalesRow[]): { saleCount: number; revenueUsd: number } {
  return {
    saleCount: rows.reduce((a, r) => a + r.saleCount, 0),
    revenueUsd: Math.round(rows.reduce((a, r) => a + r.revenueUsd, 0) * 100) / 100,
  }
}

export interface CourseMatrixRow {
  course: string
  counts: Record<string, number> // purchaseType -> sale count, within this one course
  totalCount: number
  totalRevenue: number
  pctOfCount: number | null
  pctOfRevenue: number | null
}

export interface CourseMatrix {
  /** Purchase types actually present, ordered by overall volume (most sales first) — never a fixed/hardcoded list, since the CRM's own value set isn't guaranteed (see schema_124). "Not captured" always sorts last regardless of volume, since it isn't a real category. */
  types: string[]
  rows: CourseMatrixRow[]
  /** Company-wide totals across every course, for a bottom "Total" row — what Jamil asked for: not just per-course, but "how many full sale, how many installment... in total". */
  totals: { counts: Record<string, number>; totalCount: number; totalRevenue: number }
}

/** Jamil's ask: "course wise how many full sale, how many installment... and a total" — a cross-tab of course x purchase type, not two separate flat tables, so the actual MIX each course sells by is visible at a glance. */
export function buildCourseMatrix(rows: CourseSalesRow[]): CourseMatrix {
  const totalCount = rows.reduce((a, r) => a + r.saleCount, 0)
  const totalRevenue = rows.reduce((a, r) => a + r.revenueUsd, 0)

  const typeTotals = new Map<string, number>()
  for (const r of rows) typeTotals.set(r.purchaseType, (typeTotals.get(r.purchaseType) ?? 0) + r.saleCount)
  const types = [...typeTotals.keys()].sort((a, b) => {
    if (a === 'Not captured') return 1
    if (b === 'Not captured') return -1
    return (typeTotals.get(b) ?? 0) - (typeTotals.get(a) ?? 0)
  })

  const courseGroups = new Map<string, { counts: Record<string, number>; totalCount: number; totalRevenue: number }>()
  for (const r of rows) {
    const g = courseGroups.get(r.courseName) ?? { counts: {}, totalCount: 0, totalRevenue: 0 }
    g.counts[r.purchaseType] = (g.counts[r.purchaseType] ?? 0) + r.saleCount
    g.totalCount += r.saleCount
    g.totalRevenue += r.revenueUsd
    courseGroups.set(r.courseName, g)
  }

  const matrixRows: CourseMatrixRow[] = [...courseGroups.entries()]
    .map(([course, g]) => ({
      course,
      counts: g.counts,
      totalCount: g.totalCount,
      totalRevenue: Math.round(g.totalRevenue * 100) / 100,
      pctOfCount: totalCount > 0 ? Math.round((g.totalCount / totalCount) * 1000) / 10 : null,
      pctOfRevenue: totalRevenue > 0 ? Math.round((g.totalRevenue / totalRevenue) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue)

  return {
    types,
    rows: matrixRows,
    totals: {
      counts: Object.fromEntries(types.map((t) => [t, typeTotals.get(t) ?? 0])),
      totalCount,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
    },
  }
}

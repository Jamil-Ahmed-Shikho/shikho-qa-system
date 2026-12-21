import 'server-only'
import { cachedRpc } from './cached-rpc'

export type QualityPeriod = 'week' | 'last_week' | 'month'
export const QUALITY_PERIODS: { value: QualityPeriod; label: string }[] = [
  { value: 'last_week', label: 'Last sales week' },
  { value: 'week', label: 'This sales week' },
  { value: 'month', label: 'This month' },
]
export const parseQualityPeriod = (v: string | undefined): QualityPeriod => (v === 'week' || v === 'month' ? v : 'last_week')

export interface QualityRow {
  rank: number; total: number; agent_id: string; agent_name: string; site_name: string | null; team_name: string | null
  team_leader_name: string | null; audits_count: number; avg_percent: number; is_me: boolean; min_audits: number
}

/** Top 10 + the caller's own row (the database returns nothing else). An agent is always pinned to their own channel; staff may pass one. */
export async function loadCallQualityLeaderboard(period: QualityPeriod, channel?: string | null): Promise<QualityRow[]> {
  // The answer differs per person (their own row is pinned in), so it is remembered per person for 5 minutes.
  let rows: Record<string, unknown>[]
  try { rows = (await cachedRpc<Record<string, unknown>>(['cq', period, channel ?? 'all'], 'call_quality_leaderboard', { p_period: period, p_channel: channel ?? null }, true)).rows }
  catch (e) { throw new Error(`Could not load the call quality leaderboard: ${e instanceof Error ? e.message : String(e)}`) }
  return rows.map((r) => ({
    rank: Number(r.rank), total: Number(r.total), agent_id: r.agent_id as string, agent_name: r.agent_name as string,
    site_name: (r.site_name as string | null) ?? null, team_name: (r.team_name as string | null) ?? null,
    team_leader_name: (r.team_leader_name as string | null) ?? null, audits_count: Number(r.audits_count),
    avg_percent: Number(r.avg_percent), is_me: r.is_me === true, min_audits: Number(r.min_audits),
  }))
}

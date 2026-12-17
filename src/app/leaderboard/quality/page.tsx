import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { LeaderboardTabs } from '@/components/quiz/LeaderboardTabs'
import { card } from '@/components/quiz/ui'
import { TEAM_NAMES } from '@/types/database.types'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadCallQualityLeaderboard, parseQualityPeriod, QUALITY_PERIODS } from '@/lib/quiz/call-quality'

export const dynamic = 'force-dynamic'

const chip = (active: boolean) => ({
  padding: '6px 14px', fontSize: '13.5px', fontWeight: 600, borderRadius: 'var(--radius-pill)', textDecoration: 'none',
  background: active ? 'var(--brand)' : 'var(--brand-light)', color: active ? 'white' : 'var(--brand)',
}) as const
const medal = (n: number) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : String(n))

export default async function CallQualityLeaderboardPage({ searchParams }: { searchParams: Promise<{ period?: string; ch?: string }> }) {
  const sp = await searchParams
  const period = parseQualityPeriod(sp.period)
  const user = await getAuthUser()
  const isAgent = user?.role === 'agent'
  const channel = isAgent ? (user?.profile.team_name ?? null) : (TEAM_NAMES as readonly string[]).includes(sp.ch ?? '') ? (sp.ch as string) : null
  let rows: Awaited<ReturnType<typeof loadCallQualityLeaderboard>> | null = null
  try { rows = await loadCallQualityLeaderboard(period, channel) } catch (err) { console.error(err) }
  const me = rows?.find((r) => r.is_me) ?? null
  const min = rows?.[0]?.min_audits ?? 1
  const periodLabel = QUALITY_PERIODS.find((p) => p.value === period)?.label
  return (
    <div>
      <BackLink href={user?.role === 'agent' ? '/dashboard/agent' : '/dashboard'} label="Dashboard" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Leaderboard</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 14px' }}>
        Call Quality ranks agents{channel ? ` in ${channel}` : ''} by the average score of their audited calls. You need at least {min} audited {min === 1 ? "call" : "calls"} in the period to be ranked.
      </p>
      <LeaderboardTabs active="quality" />
      {!isAgent && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <Link href={`/leaderboard/quality?period=${period}`} style={chip(!channel)}>All channels</Link>
          {TEAM_NAMES.map((t) => <Link key={t} href={`/leaderboard/quality?period=${period}&ch=${encodeURIComponent(t)}`} style={chip(channel === t)}>{t}</Link>)}
        </div>
      )}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        {QUALITY_PERIODS.map((p) => <Link key={p.value} href={`/leaderboard/quality?period=${p.value}${channel && !isAgent ? `&ch=${encodeURIComponent(channel)}` : ''}`} style={chip(period === p.value)}>{p.label}</Link>)}
      </div>
      {rows === null ? (
        <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>The leaderboard could not be loaded right now. Try reloading shortly.</div>
      ) : (
        <>
          {me && (
            <div style={{ ...card, marginBottom: '16px', background: 'linear-gradient(135deg, var(--brand), var(--accent))', color: 'white', border: 'none' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', opacity: 0.85 }}>YOUR POSITION · {periodLabel?.toUpperCase()}</div>
              <div style={{ fontSize: '30px', fontWeight: 700 }}>#{me.rank} <span style={{ fontSize: '15px', fontWeight: 500, opacity: 0.9 }}>of {me.total} · {me.avg_percent}% · {me.audits_count} audits</span></div>
            </div>
          )}
          <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 18px', fontSize: '14px', fontWeight: 600, borderBottom: '1px solid var(--border)' }}>Top 10 · {channel ?? 'All channels'} · {periodLabel}</div>
            {rows.length === 0 && <div style={{ padding: '26px 18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>Nobody has an audited call in this period yet.</div>}
            {rows.filter((r) => r.rank <= 10).map((r) => (
              <div key={r.agent_id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 18px', borderTop: '1px solid var(--border)', background: r.is_me ? 'var(--brand-light)' : 'transparent' }}>
                <div style={{ width: '34px', textAlign: 'center', fontSize: r.rank <= 3 ? '20px' : '14px', fontWeight: 700, color: 'var(--text-secondary)' }}>{medal(r.rank)}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 600, overflowWrap: 'anywhere' }}>{r.agent_name}{r.is_me ? ' (you)' : ''}</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{[r.team_name, r.site_name, r.team_leader_name ? `TL ${r.team_leader_name}` : null].filter(Boolean).join(' · ')} · {r.audits_count} audits</div>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--brand)', minWidth: '58px', textAlign: 'right' }}>{r.avg_percent}%</div>
              </div>
            ))}
            {me && me.rank > 10 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 18px', borderTop: '2px solid var(--border)', background: 'var(--brand-light)' }}>
                <div style={{ width: '34px', textAlign: 'center', fontSize: '14px', fontWeight: 700 }}>{me.rank}</div>
                <div style={{ flex: 1, fontSize: '14.5px', fontWeight: 600 }}>{me.agent_name} (you)</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--brand)' }}>{me.avg_percent}%</div>
              </div>
            )}
          </div>
          {user?.role === 'agent' && !me && <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginTop: '12px' }}>You are not ranked yet — you need at least {min} audited {min === 1 ? "call" : "calls"} in this period.</p>}
        </>
      )}
    </div>
  )
}

import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { BadgePill } from '@/components/quiz/BadgePill'
import { LeaderboardTabs } from '@/components/quiz/LeaderboardTabs'
import { card } from '@/components/quiz/ui'
import { getAuthUser } from '@/lib/auth/auth.service'
import { badgeFor, formatAvgTime, parsePeriod, PERIODS, rankRows, type LeaderboardPeriod } from '@/lib/quiz/badges'
import { loadBadgeBands, loadLeaderboard } from '@/lib/quiz/quiz.service'

export const dynamic = 'force-dynamic'

const TOP = 10

type Search = { period?: string; view?: string; site?: string; tl?: string; ch?: string }

function href(base: Search, patch: Search): string {
  const merged = { ...base, ...patch }
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(merged)) if (v) qs.set(k, v)
  return `/leaderboard?${qs.toString()}`
}

const chip = (active: boolean) => ({
  padding: '6px 14px', fontSize: '13.5px', fontWeight: 600, borderRadius: 'var(--radius-pill)', textDecoration: 'none',
  background: active ? 'var(--brand)' : 'var(--brand-light)', color: active ? 'white' : 'var(--brand)',
}) as const

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams
  const period: LeaderboardPeriod = parsePeriod(sp.period)
  const user = await getAuthUser()
  const isAgent = user?.role === 'agent'

  let rows: Awaited<ReturnType<typeof loadLeaderboard>> | null = null
  let bands: Awaited<ReturnType<typeof loadBadgeBands>> = []
  try {
    ;[rows, bands] = await Promise.all([loadLeaderboard(period), loadBadgeBands()])
  } catch (err) {
    console.error(err)
  }

  const agentChannel = isAgent ? (user?.profile.team_name ?? null) : null
  const backHref = isAgent ? '/dashboard/agent' : '/dashboard'
  const header = (
    <>
      <BackLink href={backHref} label="Dashboard" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Leaderboard</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 14px' }}>
        Quiz ranks agents{agentChannel ? ` in ${agentChannel}` : ''} by average quiz score for the period. A quiz you missed counts as 0%. Ties go to the faster finisher.
      </p>
      <LeaderboardTabs active="quiz" />
    </>
  )

  if (rows === null) {
    return (
      <div>
        {header}
        <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>The leaderboard could not be loaded right now. Try reloading shortly.</div>
      </div>
    )
  }

  // Channel-wise: an agent only sees their own channel; staff can pick one (or all).
  const channelsAll = [...new Set(rows.map((r) => r.team_name).filter((t): t is string => !!t))].sort()
  const channel = isAgent ? (user?.profile.team_name ?? '~none~') : (sp.ch && channelsAll.includes(sp.ch) ? sp.ch : null)
  if (channel) rows = rows.filter((r) => r.team_name === channel)
  const me = rows.find((r) => r.is_me) ?? null
  const view = sp.view === 'site' || sp.view === 'tl' ? sp.view : 'overall'
  const site = sp.site ?? me?.site_name ?? undefined
  const tl = sp.tl ?? me?.team_leader_id ?? undefined

  const sites = [...new Set(rows.map((r) => r.site_name).filter((s): s is string => !!s))].sort()
  const tls = [...new Map(rows.filter((r) => r.team_leader_id).map((r) => [r.team_leader_id as string, r.team_leader_name ?? 'Unknown'])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))

  let scoped = rows
  let viewLabel = channel && channel !== '~none~' ? channel : 'Overall'
  if (view === 'site') { scoped = rows.filter((r) => r.site_name === site); viewLabel = `${site ?? 'Site'} site` }
  if (view === 'tl') { scoped = rows.filter((r) => r.team_leader_id === tl); viewLabel = `${tls.find(([id]) => id === tl)?.[1] ?? 'Team'}'s team` }

  const ranked = rankRows(scoped)
  const myRow = ranked.find((r) => r.is_me) ?? null
  const shown = ranked.slice(0, TOP)
  const base: Search = { period, view: view === 'overall' ? undefined : view, site: sp.site, tl: sp.tl, ch: isAgent ? undefined : sp.ch }
  const medal = (n: number) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : String(n))
  const myBadge = myRow ? badgeFor(bands, myRow.avg_percent) : null

  return (
    <div>
      {header}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
        {PERIODS.map((p) => <Link key={p.value} href={href(base, { period: p.value })} style={chip(period === p.value)}>{p.label}</Link>)}
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <Link href={href(base, { view: undefined })} style={chip(view === 'overall')}>Overall</Link>
        <Link href={href(base, { view: 'site' })} style={chip(view === 'site')}>By site</Link>
        <Link href={href(base, { view: 'tl' })} style={chip(view === 'tl')}>By Team Lead</Link>
      </div>
      {!isAgent && channelsAll.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
          <Link href={href(base, { ch: undefined })} style={chip(!channel)}>All channels</Link>
          {channelsAll.map((c) => <Link key={c} href={href(base, { ch: c })} style={chip(channel === c)}>{c}</Link>)}
        </div>
      )}
      {view === 'site' && sites.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
          {sites.map((s) => <Link key={s} href={href(base, { view: 'site', site: s })} style={chip(s === site)}>{s}</Link>)}
        </div>
      )}
      {view === 'tl' && tls.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
          {tls.map(([id, name]) => <Link key={id} href={href(base, { view: 'tl', tl: id })} style={chip(id === tl)}>{name}</Link>)}
        </div>
      )}

      {myRow && (
        <div style={{ ...card, marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', background: 'linear-gradient(135deg, var(--brand), var(--accent))', color: 'white', border: 'none' }}>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', opacity: 0.85 }}>YOUR POSITION · {viewLabel.toUpperCase()}</div>
            <div style={{ fontSize: '30px', fontWeight: 700 }}>#{myRow.rank} <span style={{ fontSize: '15px', fontWeight: 500, opacity: 0.9 }}>of {ranked.length} · {myRow.avg_percent}%</span></div>
          </div>
          {myBadge && <span style={{ padding: '6px 16px', fontSize: '14px', fontWeight: 700, borderRadius: 'var(--radius-pill)', background: 'white', color: myBadge.color }}>{myBadge.label}</span>}
        </div>
      )}

      {isAgent && !myRow && (
        <div style={{ ...card, marginBottom: '16px', fontSize: '14px' }}>
          <strong>You have no rank for {PERIODS.find((p) => p.value === period)?.label.toLowerCase()} yet.</strong>{' '}
          A new score can take up to 5 minutes to appear.
          {period === 'today' && <> <Link href={href(base, { period: 'week' })} style={{ color: 'var(--brand)', fontWeight: 600 }}>See your rank for this week →</Link></>}
        </div>
      )}

      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 18px', fontSize: '14px', fontWeight: 600, borderBottom: '1px solid var(--border)' }}>{viewLabel} · {PERIODS.find((p) => p.value === period)?.label}</div>
        {shown.length === 0 && <div style={{ padding: '26px 18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>No finished quizzes in this period yet.</div>}
        {shown.map((r) => {
          const b = badgeFor(bands, r.avg_percent)
          const showBadge = b && (b.show_on_leaderboard || r.is_me)
          return (
            <div key={r.agent_id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 18px', borderTop: '1px solid var(--border)', background: r.is_me ? 'var(--brand-light)' : 'transparent' }}>
              <div style={{ width: '34px', textAlign: 'center', fontSize: r.rank <= 3 ? '20px' : '14px', fontWeight: 700, color: 'var(--text-secondary)' }}>{medal(r.rank)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '14.5px', fontWeight: 600, overflowWrap: 'anywhere' }}>{r.agent_name}{r.is_me ? ' (you)' : ''}</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  {[r.site_name, r.team_leader_name ? `TL ${r.team_leader_name}` : null].filter(Boolean).join(' · ')}
                  {' · '}{r.quizzes_taken}/{r.quizzes_total} taken · avg {formatAvgTime(r.avg_seconds)}
                </div>
              </div>
              {showBadge && b && <BadgePill label={b.label} color={b.color} />}
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--brand)', minWidth: '58px', textAlign: 'right' }}>{r.avg_percent}%</div>
            </div>
          )
        })}
        {myRow && myRow.rank > TOP && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 18px', borderTop: '2px solid var(--border)', background: 'var(--brand-light)' }}>
            <div style={{ width: '34px', textAlign: 'center', fontSize: '14px', fontWeight: 700 }}>{myRow.rank}</div>
            <div style={{ flex: 1, fontSize: '14.5px', fontWeight: 600 }}>{myRow.agent_name} (you)</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--brand)' }}>{myRow.avg_percent}%</div>
          </div>
        )}
      </div>
      {ranked.length > TOP && <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '10px' }}>Showing the top {TOP} of {ranked.length}.</p>}
    </div>
  )
}

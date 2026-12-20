import { redirect } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadChannelParameters, loadClips, myClipsThisMonth } from '@/lib/library/service'
import { COACH_ROLES, daysLeft, EXPIRING_SOON_DAYS, LIBRARY_CHANNELS, LOW_CLIP_COUNT, MONTHLY_CLIP_TARGET } from '@/lib/library/rules'

export default async function CoveragePage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await getAuthUser()
  if (!user) redirect('/auth/login')
  if (!COACH_ROLES.includes(user.role)) redirect('/library')
  const sp = await searchParams
  const channel = LIBRARY_CHANNELS.includes(sp.channel ?? '') ? sp.channel! : LIBRARY_CHANNELS[0]

  const [clips, channels, mine] = await Promise.all([loadClips(), loadChannelParameters(), myClipsThisMonth(user.profile.id)])
  const own = clips.filter((c) => c.team_name === channel)
  const rows = (channels[channel]?.parameters ?? []).map((p) => {
    // Matched by name, so a new scorecard version keeps counting older clips.
    const matching = own.filter((c) => c.parameters.includes(p.name))
    const soon = matching.filter((c) => daysLeft(c.call_started_at) <= EXPIRING_SOON_DAYS).length
    return { ...p, live: matching.length, soon }
  }).sort((a, b) => (a.live - a.soon) - (b.live - b.soon))

  return (
    <div>
      <BackLink href="/library" label="Call Library" />
      <h1>Clips per parameter</h1>
      <p className="lib-sub">
        A parameter is low when fewer than {LOW_CLIP_COUNT} of its clips will still be there in {EXPIRING_SOON_DAYS} days.
      </p>
      <div className="lib-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '13.5px', marginBottom: '8px' }}>
          <span>Your clips this month</span>
          <b>{mine} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>· target {MONTHLY_CLIP_TARGET}, no upper limit</span></b>
        </div>
        <div className="lib-meter"><div style={{ width: `${Math.min(100, (mine / MONTHLY_CLIP_TARGET) * 100)}%` }} /></div>
      </div>
      <nav className="lib-chips" aria-label="Channel" style={{ marginBottom: '12px' }}>
        {LIBRARY_CHANNELS.map((c) => (
          <a key={c} href={`/library/coverage?channel=${encodeURIComponent(c)}`} className="lib-chip" aria-current={c === channel ? 'page' : undefined}>
            {c} · {clips.filter((x) => x.team_name === c).length}
          </a>
        ))}
      </nav>
      <div className="lib-card" style={{ paddingTop: '4px', paddingBottom: '4px' }}>
        {rows.length === 0 && <div className="lib-empty">No scorecard is set for this channel.</div>}
        {rows.map((r, i) => (
          <div key={r.id} className="lib-row" style={i === 0 ? { borderTop: 'none' } : undefined}>
            <span>{r.name}</span>
            <div className="lib-meter" aria-hidden><div style={{ width: `${Math.min(100, (r.live / LOW_CLIP_COUNT) * 100)}%` }} /></div>
            <span style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <span className={r.live - r.soon < LOW_CLIP_COUNT ? 'lib-pill lib-pill-low' : 'lib-pill lib-pill-ok'}>
                {r.live} clip{r.live === 1 ? '' : 's'}{r.live - r.soon < LOW_CLIP_COUNT ? ' · low' : ''}
              </span>
              {r.soon > 0 && <span className="lib-pill lib-pill-warn">{r.soon} expiring</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

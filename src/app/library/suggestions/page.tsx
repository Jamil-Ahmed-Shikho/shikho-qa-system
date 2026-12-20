import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadSuggestedCalls } from '@/lib/library/service'
import { clock, COACH_ROLES, LIBRARY_CHANNELS, SUGGEST_DAYS, SUGGEST_MIN_SCORE, SUGGEST_MIN_SECONDS } from '@/lib/library/rules'
import { formatDhakaDateTime } from '@/lib/dates/format'

const SHOWN = 30

export default async function SuggestedCallsPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await getAuthUser()
  if (!user) redirect('/auth/login')
  if (!COACH_ROLES.includes(user.role)) redirect('/library')
  const sp = await searchParams
  const channel = LIBRARY_CHANNELS.includes(sp.channel ?? '') ? sp.channel! : ''
  const calls = await loadSuggestedCalls().catch((err) => { console.error(err); return null })
  const shown = (calls ?? []).filter((c) => !channel || c.team === channel)

  return (
    <div>
      <BackLink href="/library" label="Call Library" />
      <h1>Suggested calls</h1>
      <p className="lib-sub">
        Calls from the last {SUGGEST_DAYS} days that scored {SUGGEST_MIN_SCORE}% or more, ran over {SUGGEST_MIN_SECONDS / 60} minutes and are not in the library yet. At most two per counselor. Listen and pick the good part.
      </p>
      <nav className="lib-chips" aria-label="Channel" style={{ marginBottom: '12px' }}>
        {['', ...LIBRARY_CHANNELS].map((c) => (
          <a key={c || 'all'} href={c ? `/library/suggestions?channel=${encodeURIComponent(c)}` : '/library/suggestions'} className="lib-chip" aria-current={c === channel ? 'page' : undefined}>
            {c || 'All channels'}
          </a>
        ))}
      </nav>
      {calls === null ? (
        <p role="alert" style={{ fontSize: '14px', color: 'var(--alert)' }}>Suggestions could not be loaded right now.</p>
      ) : shown.length === 0 ? (
        <div className="lib-card lib-empty"><i className="ti ti-sparkles" aria-hidden />No suggestions right now. You can still add any call from a call list.</div>
      ) : (
        shown.slice(0, SHOWN).map((c) => (
          <div key={c.callId} className="lib-card lib-head">
            <div>
              <div style={{ fontSize: '15px', fontWeight: 600 }}>{c.agentName}</div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>{c.team} · {formatDhakaDateTime(c.startedAt)} · {clock(c.seconds)}</div>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <span className="lib-pill lib-pill-ok">{Math.round(c.score)}%</span>
              <Link href={`/library/add?lead=${c.leadId}&call=${c.callId}`} className="lib-btn"><i className="ti ti-headphones" aria-hidden /> Listen &amp; add</Link>
            </div>
          </div>
        ))
      )}
    </div>
  )
}

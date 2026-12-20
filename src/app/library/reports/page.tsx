import { redirect } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadImprovementReport, loadListeningReport, IMPROVEMENT_WINDOW_DAYS } from '@/lib/library/report'
import { LIBRARY_CHANNELS, MONTHLY_CLIP_TARGET, REPORT_ROLES } from '@/lib/library/rules'
import { PERIOD_OPTIONS, periodRange, type Period } from '@/lib/dates/sales-week'

const LIST_LIMIT = 60
const rate = (fail: number, total: number) => Math.round((fail / total) * 100)

export default async function LibraryReportsPage({ searchParams }: { searchParams: Promise<{ view?: string; period?: string; channel?: string }> }) {
  const user = await getAuthUser()
  if (!user) redirect('/auth/login')
  if (!REPORT_ROLES.includes(user.role)) redirect('/library')
  const sp = await searchParams
  const view = sp.view === 'improvement' ? 'improvement' : 'listening'
  const period: Period = PERIOD_OPTIONS.find((p) => p.value === sp.period)?.value ?? 'last_30'
  const channel = LIBRARY_CHANNELS.includes(sp.channel ?? '') ? sp.channel! : ''
  const href = (over: Record<string, string>) => `/library/reports?${new URLSearchParams({ view, period, channel, ...over })}`

  const chip = (label: string, over: Record<string, string>, on: boolean) => (
    <a key={label} href={href(over)} className="lib-chip" aria-current={on ? 'page' : undefined}>{label}</a>
  )

  return (
    <div>
      <BackLink href="/library" label="Call Library" />
      <h1>Library reports</h1>
      <p className="lib-sub">
        {user.role === 'team_lead' ? 'Your team.' : user.role === 'manager' ? 'Counselors in your reporting line.' : 'All counselors with a login.'} A clip counts as listened when at least half of it was played.
      </p>
      <nav className="lib-chips" aria-label="Report">
        {chip('Listening', { view: 'listening' }, view === 'listening')}
        {chip('Improvement', { view: 'improvement' }, view === 'improvement')}
      </nav>
      {view === 'listening' && <nav className="lib-chips" aria-label="Period">{PERIOD_OPTIONS.map((p) => chip(p.label, { period: p.value }, p.value === period))}</nav>}
      <nav className="lib-chips" aria-label="Channel" style={{ marginBottom: '14px' }}>
        {['', ...LIBRARY_CHANNELS].map((c) => chip(c || 'All channels', { channel: c }, c === channel))}
      </nav>
      {view === 'listening' ? <Listening period={period} channel={channel} showCoaches={user.role !== 'team_lead' && user.role !== 'manager'} /> : <Improvement channel={channel} />}
    </div>
  )
}

const failed = (
  <p role="alert" style={{ fontSize: '14px', color: 'var(--alert)' }}>This report could not be loaded right now. It does not mean there is nothing to show.</p>
)

async function Listening({ period, channel, showCoaches }: { period: Period; channel: string; showCoaches: boolean }) {
  const { from, to } = periodRange(period)
  const r = await loadListeningReport(from, to, channel).catch((err) => { console.error(err); return null })
  if (!r) return failed
  const pct = r.counselors ? Math.round((r.listeners / r.counselors) * 100) : 0

  return (
    <>
      <div className="lib-tiles">
        <Tile value={`${r.listeners} of ${r.counselors}`} label={`counselors listened (${pct}%)`} />
        <Tile value={String(r.clipsHeard)} label="clips listened" />
        <Tile value={r.sent ? `${r.sentHeard} of ${r.sent}` : '0'} label="recommendations heard" />
        <Tile value={`${r.unheardClips} of ${r.liveClips}`} label="clips nobody here has heard" />
      </div>

      <Table title="By Team Lead" empty="No counselors to show." head={['Team Lead', 'Listened', 'Clips', 'Waiting']}
        rows={r.teams.map((t) => [t.leader, `${t.listeners} of ${t.counselors}`, t.clips, t.waiting])} />
      <Table title="Recommended and not heard yet" empty="Nothing is waiting." head={['Counselor', 'Clip', 'From', 'Days']}
        rows={r.waiting.slice(0, LIST_LIMIT).map((w) => [w.counselor, `${w.clip.counselor} · ${w.clip.parameters}`, w.by, w.days])} more={r.waiting.length - LIST_LIMIT} />
      <Table title="Did not listen to any clip in this period" empty="Everyone listened." head={['Counselor', 'Channel', 'Team Lead']}
        rows={r.notListened.slice(0, LIST_LIMIT).map((p) => [p.name, p.team, p.leader])} more={r.notListened.length - LIST_LIMIT} />
      <Table title="Most listened clips" empty="No clip was listened to in this period." head={['Call by', 'Parameters', 'Listens']}
        rows={r.topClips.map((c) => [c.counselor, c.parameters, c.listens])} />
      {showCoaches && (
        <Table title={`Clips added by coaches in this period (monthly target ${MONTHLY_CLIP_TARGET})`} empty="No clips were added in this period." head={['Coach', 'Clips']}
          rows={r.coaches.map((c) => [c.name, c.clips])} />
      )}
    </>
  )
}

async function Improvement({ channel }: { channel: string }) {
  const r = await loadImprovementReport(channel).catch((err) => { console.error(err); return null })
  if (!r) return failed

  return (
    <>
      <p className="lib-sub">
        For each counselor who listened to a clip on a parameter: how often they missed it in audits during the {IMPROVEMENT_WINDOW_DAYS} days before the first listen, and in audits since. It shows change, not proof that the clip caused it.
      </p>
      <p className="lib-sub">{r.waitingForAudit} listen{r.waitingForAudit === 1 ? ' is' : 's are'} not counted yet, because there is no audit on both sides of it.</p>
      <Table title="By parameter" empty="Nothing to compare yet." head={['Parameter', 'Counselors', 'Missed before', 'Missed after']}
        rows={r.parameters.map((p) => [
          p.parameter,
          p.counselors < 5 ? `${p.counselors} (too few to judge)` : p.counselors,
          `${rate(p.beforeFail, p.before)}% of ${p.before}`,
          `${rate(p.afterFail, p.after)}% of ${p.after}`,
        ])} />
      <Table title="Counselors who had missed it before listening" empty="Nothing to compare yet." head={['Counselor', 'Parameter', 'Before', 'After']}
        rows={r.people.slice(0, LIST_LIMIT).map((p) => [p.name, p.parameter, `${p.beforeFail} of ${p.before} missed`, `${p.afterFail} of ${p.after} missed`])} more={r.people.length - LIST_LIMIT} />
    </>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="lib-card" style={{ margin: 0 }}>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: '22px', fontWeight: 600, color: 'var(--text-primary)' }}>{value}</div>
      <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>{label}</div>
    </div>
  )
}

function Table({ title, head, rows, empty, more = 0 }: { title: string; head: string[]; rows: (string | number)[][]; empty: string; more?: number }) {
  return (
    <section>
      <h2 className="lib-shelf">{title}</h2>
      <div className="lib-card lib-table-wrap">
        {rows.length === 0 ? (
          <div style={{ fontSize: '13.5px', color: 'var(--text-muted)' }}>{empty}</div>
        ) : (
          <table className="lib-table">
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        )}
        {more > 0 && <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '8px' }}>and {more} more</div>}
      </div>
    </section>
  )
}

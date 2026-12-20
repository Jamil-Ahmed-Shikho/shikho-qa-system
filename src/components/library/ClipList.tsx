'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { logListen, removeClip, toggleUseful } from '@/lib/library/actions'
import { RecommendPanel } from './RecommendPanel'
import { clock, daysLeft } from '@/lib/library/rules'
import type { LibraryClip, Recipient } from '@/lib/library/service'

const PAGE = 30

interface Props {
  clips: LibraryClip[]
  myTeam: string | null
  viewerId: string
  role: string
  weak: string[] // the counselor's weakest parameters (empty for staff)
  recipients: Recipient[] // who this viewer may recommend to (empty if nobody)
}

export function ClipList({ clips, myTeam, viewerId, role, weak, recipients }: Props) {
  const [sort, setSort] = useState<'new' | 'useful'>('new')
  const channels = useMemo(() => [...new Set(clips.map((c) => c.team_name))].sort(), [clips])
  const [search, setSearch] = useState('')
  const [channel, setChannel] = useState(myTeam && channels.includes(myTeam) ? myTeam : '')
  const [parameter, setParameter] = useState('')
  const [klass, setKlass] = useState('')
  const [course, setCourse] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)

  const inChannel = clips.filter((c) => !channel || c.team_name === channel)
  const options = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const words = search.trim().toLowerCase()
  const filtered = inChannel.filter((c) =>
    (!words || c.agent_name.toLowerCase().includes(words)) &&
    (!parameter || c.parameters.includes(parameter)) &&
    (!klass || c.class_label === klass) &&
    (!course || c.course_label === course))
  const ordered = sort === 'useful' ? [...filtered].sort((a, b) => b.useful_count - a.useful_count) : filtered

  // The two "for you" shelves: unheard picks from a coach, then unheard clips on weak parameters (own channel first).
  const fromCoach = role === 'agent' ? clips.filter((c) => c.recommended_by.length > 0 && !c.listened) : []
  const forWeak = role === 'agent'
    ? clips
      .filter((c) => !c.listened && c.agent_id !== viewerId && !fromCoach.includes(c) && c.parameters.some((p) => weak.includes(p)))
      .sort((a, b) => Number(b.team_name === myTeam) - Number(a.team_name === myTeam) || b.useful_count - a.useful_count)
      .slice(0, 3)
    : []

  const card = (c: LibraryClip, shelf: string) => (
    <Clip key={`${shelf}:${c.id}`} clip={c} playing={open === `${shelf}:${c.id}`} onPlay={() => setOpen(`${shelf}:${c.id}`)} recipients={recipients}
      canRemove={role === 'super_admin' || role === 'qa_manager' || (role === 'qa_auditor' && c.added_by === viewerId)} />
  )

  const filter = (label: string, value: string, set: (v: string) => void, all: string, values: string[]) => (
    <select aria-label={label} value={value} onChange={(e) => { set(e.target.value); setShown(PAGE) }} className="lib-input">
      <option value="">{all}</option>
      {values.map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  )

  return (
    <div>
      {fromCoach.length > 0 && (
        <section>
          <h2 className="lib-shelf"><i className="ti ti-user-star" aria-hidden /> From your coach</h2>
          {fromCoach.map((c) => card(c, 'coach'))}
        </section>
      )}
      {forWeak.length > 0 && (
        <section>
          <h2 className="lib-shelf"><i className="ti ti-target-arrow" aria-hidden /> For your weak areas</h2>
          <p className="lib-sub" style={{ margin: '0 0 10px' }}>Picked from your audits: {weak.join(', ')}.</p>
          {forWeak.map((c) => card(c, 'weak'))}
        </section>
      )}
      {(fromCoach.length > 0 || forWeak.length > 0) && <h2 className="lib-shelf">All clips</h2>}

      <div className="lib-card">
        <div className="lib-search">
          <i className="ti ti-search" aria-hidden />
          <input aria-label="Search by counselor name" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE) }} className="lib-input" />
        </div>
        {channels.length > 0 && (
          <div className="lib-chips" role="group" aria-label="Channel">
            {['', ...channels].map((c) => (
              <button key={c || 'all'} type="button" className="lib-chip" aria-pressed={channel === c} onClick={() => { setChannel(c); setParameter(''); setShown(PAGE) }}>
                {c || 'All channels'}
              </button>
            ))}
          </div>
        )}
        <div className="lib-filters">
          {filter('Parameter', parameter, setParameter, 'All parameters', options(inChannel.flatMap((c) => c.parameters)))}
          {filter('Class', klass, setKlass, 'All classes', options(inChannel.map((c) => c.class_label)))}
          {filter('Course', course, setCourse, 'All courses', options(inChannel.map((c) => c.course_label)))}
        </div>
      </div>

      <div className="lib-head" style={{ marginBottom: '10px' }}>
        <span className="lib-sub" style={{ margin: 0 }}>{filtered.length} clip{filtered.length === 1 ? '' : 's'}</span>
        <div className="lib-chips" role="group" aria-label="Order" style={{ margin: 0 }}>
          <button type="button" className="lib-chip" aria-pressed={sort === 'new'} onClick={() => setSort('new')}>Newest</button>
          <button type="button" className="lib-chip" aria-pressed={sort === 'useful'} onClick={() => setSort('useful')}>Most useful</button>
        </div>
      </div>
      {filtered.length === 0 && (
        <div className="lib-card lib-empty">
          <i className="ti ti-headphones" aria-hidden />
          {clips.length === 0 ? 'No clips yet. Good calls picked by your Sales Coaches will appear here.' : 'No clips match. Try another channel or parameter.'}
        </div>
      )}

      {ordered.slice(0, shown).map((c) => card(c, 'all'))}
      {filtered.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="lib-btn">Show more</button>
      )}
    </div>
  )
}

function Clip({ clip, playing, onPlay, canRemove, recipients }: { clip: LibraryClip; playing: boolean; onPlay: () => void; canRemove: boolean; recipients: Recipient[] }) {
  const [useful, setUseful] = useState(clip.mine_useful)
  const [recommending, setRecommending] = useState(false)
  const usefulCount = clip.useful_count - (clip.mine_useful ? 1 : 0) + (useful ? 1 : 0)
  async function tapUseful() {
    setUseful(!useful)
    const res = await toggleUseful(clip.id)
    setUseful(res.ok ? res.useful : useful)
  }
  const router = useRouter()
  const [listened, setListened] = useState(clip.listened)
  const [problem, setProblem] = useState<string | null>(null)
  const heard = useRef(new Set<number>())
  const sent = useRef(0)
  const length = clip.end_seconds - clip.start_seconds

  // Seconds actually played — skipping ahead does not count.
  function report(force = false) {
    const count = heard.current.size
    const crossed = !listened && count * 2 >= length
    if (count <= sent.current || (!force && !crossed && count - sent.current < 30)) return
    sent.current = count
    void logListen(clip.id, count).then((r) => { if (r.listened) setListened(true) })
  }

  async function explain(src: string) {
    const res = await fetch(src, { headers: { Range: 'bytes=0-0' } }).catch(() => null)
    setProblem(res && !res.ok ? await res.text() : 'This clip could not be played.')
  }

  async function remove() {
    if (!window.confirm('Remove this clip from the library?')) return
    const res = await removeClip(clip.id)
    if (!res.ok) return setProblem(res.error)
    router.refresh()
  }

  const src = `/api/library/clips/${clip.id}/audio`
  const left = daysLeft(clip.call_started_at)
  const initials = clip.agent_name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <article className="lib-card">
      <div className="lib-clip-top">
        <div className="lib-avatar" aria-hidden>{initials}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '15px', fontWeight: 600, overflowWrap: 'anywhere' }}>{clip.agent_name}</div>
          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
            {clip.team_name} · {new Date(clip.call_started_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })} · {clock(length)}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '5px' }}>
          {listened && <span className="lib-pill lib-pill-ok"><i className="ti ti-check" aria-hidden /> Listened</span>}
          <span className={left <= 14 ? 'lib-pill lib-pill-warn' : 'lib-pill'}>{left} day{left === 1 ? '' : 's'} left</span>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '12px' }}>
        {clip.parameters.map((p) => <span key={p} className="lib-tag">{p}</span>)}
        {[clip.class_label, clip.course_label].filter(Boolean).map((v) => <span key={v} className="lib-tag lib-tag-soft">{v}</span>)}
      </div>
      {clip.recommended_by.length > 0 && (
        <p style={{ margin: '10px 0 0', fontSize: '12.5px', fontWeight: 600, color: 'var(--accent)' }}>
          <i className="ti ti-user-star" aria-hidden /> Recommended to you by {[...new Set(clip.recommended_by)].join(', ')}
        </p>
      )}
      <p className="lib-note">{clip.note}</p>
      {playing ? (
        <audio
          controls autoPlay src={src} style={{ width: '100%' }} controlsList="nodownload"
          onTimeUpdate={(e) => { heard.current.add(Math.floor(e.currentTarget.currentTime)); report() }}
          onPause={() => report(true)}
          onEnded={() => report(true)}
          onError={() => void explain(src)}
        />
      ) : (
        <button type="button" onClick={onPlay} className="lib-btn lib-btn-primary"><i className="ti ti-player-play-filled" aria-hidden /> Listen</button>
      )}
      <div className="lib-actions">
        <button type="button" className="lib-chip" aria-pressed={useful} onClick={tapUseful}>
          <i className={useful ? 'ti ti-thumb-up-filled' : 'ti ti-thumb-up'} aria-hidden /> Useful{usefulCount > 0 ? ` · ${usefulCount}` : ''}
        </button>
        {recipients.length > 0 && (
          <button type="button" className="lib-chip" aria-expanded={recommending} onClick={() => setRecommending(!recommending)}>
            <i className="ti ti-send" aria-hidden /> Recommend
          </button>
        )}
      </div>
      {recommending && <RecommendPanel clipId={clip.id} recipients={recipients} onClose={() => setRecommending(false)} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', fontSize: '12px', color: 'var(--text-muted)' }}>
        <span>Picked by {clip.added_by_name}</span>
        {canRemove && <button type="button" onClick={remove} style={{ border: 'none', background: 'none', color: 'var(--alert)', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer', minHeight: '32px' }}><i className="ti ti-trash" aria-hidden /> Remove</button>}
      </div>
      {problem && <div role="alert" style={{ color: 'var(--alert)', fontSize: '13px', marginTop: '6px' }}>{problem}</div>}
    </article>
  )
}

'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { addClip } from '@/lib/library/actions'
import { CLIP_MAX_SECONDS, clock, parseClock, NOTE_MAX, type CourseOption } from '@/lib/library/rules'
import { useUnsavedGuard } from '@/lib/ui/use-unsaved'
import type { ParameterOption } from '@/lib/library/service'

interface Props {
  callId: string
  leadId: string
  audioSrc: string
  ownerTeam: string | null // null = the CRM could not say who took the call
  agents: { id: string; name: string; team: string }[]
  parametersByChannel: Record<string, ParameterOption[]>
  courses: CourseOption[]
  classNo: number | null
}

export function AddClipForm({ callId, leadId, audioSrc, ownerTeam, agents, parametersByChannel, courses, classNo }: Props) {
  const router = useRouter()
  const audio = useRef<HTMLAudioElement>(null)
  const stopAt = useRef<number | null>(null)
  const [agentId, setAgentId] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [course, setCourse] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(0)
  useUnsavedGuard(!!(start || end || picked.length || note))

  const team = ownerTeam ?? agents.find((a) => a.id === agentId)?.team ?? null
  const parameters = team ? parametersByChannel[team] ?? [] : []
  const groups = [...new Set(parameters.map((p) => p.category))]
  const s = parseClock(start)
  const e = parseClock(end)
  const length = s !== null && e !== null && e > s ? e - s : null

  const now = () => clock(audio.current?.currentTime ?? 0)
  function preview() {
    if (!audio.current || s === null || e === null) return
    stopAt.current = e
    audio.current.currentTime = s
    void audio.current.play()
  }

  // Courses for the lead's class sold this week come first.
  const suggested = courses.filter((c) => classNo !== null && c.classNo === classNo && c.sold7d > 0)
  const others = courses.filter((c) => !suggested.includes(c))

  async function save() {
    if (s === null || e === null) return setError('Mark a start and a later end.')
    setBusy(true)
    setError(null)
    const res = await addClip({ callId, leadId, agentId: agentId || null, start: s, end: e, parameterIds: picked, course: course || null, note })
    setBusy(false)
    if (!res.ok) return setError(res.error)
    // Keep the player open: one call can hold several good moments.
    setStart(''); setEnd(''); setPicked([]); setNote('')
    setSaved((n) => n + 1)
    router.refresh()
  }

  return (
    <div>
      <section className="lib-card">
        <h2 className="lib-step"><span>1</span> Mark the good part (up to 5 minutes)</h2>
        <audio
          ref={audio} controls preload="metadata" src={audioSrc} style={{ width: '100%' }} controlsList="nodownload"
          onTimeUpdate={() => {
            if (stopAt.current !== null && audio.current && audio.current.currentTime >= stopAt.current) {
              audio.current.pause()
              stopAt.current = null
            }
          }}
        />
        <div className="lib-marks">
          <div>
            <button type="button" className="lib-btn" onClick={() => setStart(now())}><i className="ti ti-player-track-next" aria-hidden /> Mark start</button>
            <input className="lib-input" aria-label="Clip start (minutes:seconds)" placeholder="0:00" value={start} onChange={(ev) => setStart(ev.target.value)} />
          </div>
          <div>
            <button type="button" className="lib-btn" onClick={() => setEnd(now())}><i className="ti ti-player-stop" aria-hidden /> Mark end</button>
            <input className="lib-input" aria-label="Clip end (minutes:seconds)" placeholder="0:00" value={end} onChange={(ev) => setEnd(ev.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '10px' }}>
          <button type="button" className="lib-btn" onClick={preview} disabled={length === null}><i className="ti ti-player-play" aria-hidden /> Play the clip</button>
          {length !== null && (
            <span className={length > CLIP_MAX_SECONDS ? 'lib-pill lib-pill-low' : 'lib-pill lib-pill-ok'}>
              Length {clock(length)}{length > CLIP_MAX_SECONDS ? ' — too long' : ''}
            </span>
          )}
        </div>
      </section>

      <section className="lib-card">
        <h2 className="lib-step"><span>2</span> What is it a good example of?</h2>
        {ownerTeam === null && (
          <div style={{ marginBottom: '12px' }}>
            <label className="lib-label" htmlFor="agent">Counselor who took the call</label>
            <select id="agent" className="lib-input" value={agentId} onChange={(ev) => { setAgentId(ev.target.value); setPicked([]) }}>
              <option value="">Choose…</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.team}</option>)}
            </select>
          </div>
        )}
        {parameters.length === 0 && <p className="lib-sub" style={{ margin: 0 }}>Choose the counselor first.</p>}
        {groups.map((g) => (
          <div key={g}>
            {groups.length > 1 && <div className="lib-group">{g}</div>}
            <div className="lib-chips" role="group" aria-label={g} style={{ marginTop: '8px' }}>
              {parameters.filter((p) => p.category === g).map((p) => {
                const on = picked.includes(p.id)
                return (
                  <button key={p.id} type="button" className="lib-chip" aria-pressed={on} style={{ textAlign: 'left' }}
                    onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}>
                    {on && <i className="ti ti-check" aria-hidden />}{p.name}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="lib-card">
        <h2 className="lib-step"><span>3</span> Course and what to copy</h2>
        <label className="lib-label" htmlFor="course">Course {classNo !== null && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(lead is in Class {classNo})</span>}</label>
        <select id="course" className="lib-input" value={course} onChange={(ev) => setCourse(ev.target.value)}>
          <option value="">No specific course</option>
          {suggested.length > 0 && (
            <optgroup label={`Class ${classNo} — sold in the last 7 days`}>
              {suggested.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
            </optgroup>
          )}
          <optgroup label="All courses sold in the last 90 days">
            {others.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
          </optgroup>
        </select>

        <label className="lib-label" htmlFor="note" style={{ marginTop: '14px' }}>What should counselors copy from this?</label>
        <textarea id="note" className="lib-input" value={note} maxLength={NOTE_MAX} rows={3} onChange={(ev) => setNote(ev.target.value)} />
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '6px 0 0' }}>Leave the customer&apos;s name and phone number outside the clip. Every channel can hear it.</p>
      </section>

      {error && <div role="alert" style={{ color: 'var(--alert)', fontSize: '13.5px', marginBottom: '10px' }}>{error}</div>}
      {saved > 0 && <div role="status" style={{ color: 'var(--status-green)', fontSize: '13.5px', fontWeight: 600, marginBottom: '10px' }}>Added to the library. You can mark another part of this call, or <a href="/library" style={{ color: 'var(--brand)' }}>open the library</a>.</div>}
      <button type="button" onClick={save} disabled={busy} className="lib-btn lib-btn-primary lib-save">
        <i className="ti ti-plus" aria-hidden /> {busy ? 'Saving…' : 'Add to Call Library'}
      </button>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { recommendClip } from '@/lib/library/actions'
import type { Recipient } from '@/lib/library/service'

export function RecommendPanel({ clipId, recipients, onClose }: { clipId: string; recipients: Recipient[]; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const leaders = [...new Set(recipients.map((r) => r.leader))].sort()
  const mine = recipients.filter((r) => r.mine)
  const words = search.trim().toLowerCase()
  const matches = recipients.filter((r) => !words || r.name.toLowerCase().includes(words))

  function toggle(ids: string[], on: boolean) {
    const next = new Set(picked)
    for (const id of ids) on ? next.add(id) : next.delete(id)
    setPicked(next)
    setMessage(null)
  }

  async function send() {
    setBusy(true)
    const res = await recommendClip(clipId, [...picked])
    setBusy(false)
    if (!res.ok) return setMessage({ ok: false, text: res.error })
    setPicked(new Set())
    setMessage({ ok: true, text: res.sent ? `Sent to ${res.sent} counselor${res.sent === 1 ? '' : 's'}.` : 'You had already sent this clip to them.' })
  }

  return (
    <div className="lib-panel">
      <div className="lib-filters" style={{ marginTop: 0, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <input className="lib-input" aria-label="Search counselor" placeholder="Search a counselor" value={search} onChange={(e) => setSearch(e.target.value)} />
        {mine.length > 0 && (
          <button type="button" className="lib-btn" onClick={() => toggle(mine.map((r) => r.id), true)}>Add all my counselors ({mine.length})</button>
        )}
        <select className="lib-input" aria-label="Add a whole team" value="" onChange={(e) => e.target.value && toggle(recipients.filter((r) => r.leader === e.target.value).map((r) => r.id), true)}>
          <option value="">Add a whole team…</option>
          {leaders.map((l) => <option key={l} value={l}>{l}&apos;s team ({recipients.filter((r) => r.leader === l).length})</option>)}
        </select>
      </div>
      <div className="lib-people">
        {matches.map((r) => (
          <label key={r.id}>
            <input type="checkbox" checked={picked.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} />
            <span>{r.name}<small> · {r.team}</small></span>
          </label>
        ))}
        {matches.length === 0 && <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No counselor matches.</span>}
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' }}>
        <button type="button" className="lib-btn lib-btn-primary" disabled={busy || picked.size === 0} onClick={send}>{busy ? 'Sending…' : `Send to ${picked.size}`}</button>
        <button type="button" className="lib-btn" onClick={onClose}>Close</button>
        {picked.size > 0 && <button type="button" className="lib-btn" onClick={() => setPicked(new Set())}>Clear</button>}
        {message && <span role="status" style={{ fontSize: '13px', fontWeight: 600, color: message.ok ? 'var(--status-green)' : 'var(--alert)' }}>{message.text}</span>}
      </div>
    </div>
  )
}

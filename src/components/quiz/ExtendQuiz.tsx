'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { extendQuizAction } from '@/lib/quiz/actions'
import { card, errorBox, input, label, primaryBtn } from './ui'

const CHOICES = [{ label: '30 minutes', mins: 30 }, { label: '1 hour', mins: 60 }, { label: '2 hours', mins: 120 }, { label: 'Pick a time', mins: 0 }]

export function ExtendQuiz({ id, closed, waiting }: { id: string; closed: boolean; waiting: number | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [mins, setMins] = useState(60)
  const [until, setUntil] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  function submit() {
    setError(null)
    setNote(null)
    if (!reason.trim()) { setError('Write why you are extending it.'); return }
    if (!mins && !until) { setError('Pick the new closing time.'); return }
    const warning = closed ? '\n\nThis quiz has already closed, so people who took it have seen the correct answers and could share them.' : ''
    if (!confirm(`Extend the closing time? Anyone who hasn't taken the quiz can then take it.${warning}`)) return
    start(async () => {
      const r = await extendQuizAction(id, mins ? { minutes: mins } : { until }, reason)
      if (!r.ok) { setError(r.error); return }
      setNote('Extended. Tell the late agents to open the portal and take the quiz now.')
      setReason('')
      router.refresh()
    })
  }

  return (
    <div style={{ ...card, marginBottom: '18px' }}>
      <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 4px' }}>{closed ? 'Reopen for late agents' : 'Extend time for late agents'}</h2>
      <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {waiting === null ? 'Only those who haven\'t taken it can use the extra time.' : `${waiting} agent${waiting === 1 ? ' has' : 's have'} not taken it. Those who already took it can't take it again.`}
      </p>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '10px' }}>{error}</div>}
      {note && <div role="status" style={{ marginBottom: '10px', fontSize: '14px', color: 'var(--status-green)', fontWeight: 600 }}>{note}</div>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
        {CHOICES.map((c) => (
          <button key={c.label} type="button" aria-pressed={mins === c.mins} onClick={() => setMins(c.mins)} style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer', borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--border)', background: mins === c.mins ? 'var(--brand)' : 'var(--paper)', color: mins === c.mins ? '#fff' : 'var(--text-secondary)' }}>{c.label}</button>
        ))}
      </div>
      {!mins && (
        <div style={{ marginBottom: '10px', maxWidth: '260px' }}>
          <label style={label} htmlFor="extend-until">New closing time (Dhaka)</label>
          <input id="extend-until" type="datetime-local" style={input} value={until} onChange={(e) => setUntil(e.target.value)} />
        </div>
      )}
      <label style={label} htmlFor="extend-reason">Reason</label>
      <input id="extend-reason" style={{ ...input, marginBottom: '12px' }} maxLength={300} placeholder="e.g. Power cut at Jashore office" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button style={primaryBtn} disabled={pending} onClick={submit}>{pending ? 'Working…' : 'Extend time'}</button>
      {!closed && <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0 0' }}>The extra time is added to the current closing time.</p>}
      {closed && <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0 0' }}>The extra time is counted from now.</p>}
    </div>
  )
}

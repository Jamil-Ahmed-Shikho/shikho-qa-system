'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logCoachingSessionAction } from '@/lib/dm-coaching/actions'

const btn: React.CSSProperties = {
  padding: '6px 12px', fontSize: '12px', fontWeight: 500, borderRadius: 'var(--radius-sm)',
  borderWidth: '1px', borderStyle: 'solid', background: 'transparent', cursor: 'pointer',
}
const field: React.CSSProperties = {
  padding: '7px 10px', fontSize: '13px', borderRadius: 'var(--radius-sm)', borderWidth: '1px', borderStyle: 'solid',
  borderColor: 'var(--border)', background: 'var(--surface)', color: 'inherit', width: '100%',
}

const NOW_LOCAL = () => {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export function LogSessionButton({ agentId, sessionType }: { agentId: string; sessionType: 'zero_seller' | 'pip' }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [scheduledAt, setScheduledAt] = useState(NOW_LOCAL())
  const [notes, setNotes] = useState('')
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (!open) {
    return (
      <button style={{ ...btn, borderColor: 'var(--brand)', color: 'var(--brand)' }} onClick={() => setOpen(true)}>
        Log session
      </button>
    )
  }

  return (
    <div style={{ display: 'grid', gap: '6px', minWidth: '220px' }}>
      <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Date &amp; time</label>
      <input type="datetime-local" style={field} value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
      <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Notes (optional)</label>
      <input style={field} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      {error && <div role="alert" style={{ color: 'var(--alert)', fontSize: '12px' }}>{error}</div>}
      <div style={{ display: 'flex', gap: '6px' }}>
        <button
          disabled={pending}
          style={{ ...btn, color: '#fff', background: 'var(--brand)', borderColor: 'var(--brand)' }}
          onClick={() => {
            setError(null)
            start(async () => {
              const res = await logCoachingSessionAction(agentId, sessionType, new Date(scheduledAt).toISOString(), notes)
              if (!res.ok) return setError(res.error)
              setOpen(false)
              router.refresh()
            })
          }}
        >
          {pending ? 'Saving…' : 'Log it'}
        </button>
        <button disabled={pending} style={btn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}

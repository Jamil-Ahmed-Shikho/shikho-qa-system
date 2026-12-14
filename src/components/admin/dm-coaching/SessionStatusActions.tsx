'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setCoachingSessionStatusAction } from '@/lib/dm-coaching/actions'

const btn: React.CSSProperties = {
  padding: '4px 10px', fontSize: '11px', fontWeight: 500, borderRadius: 'var(--radius-sm)',
  borderWidth: '1px', borderStyle: 'solid', background: 'transparent', cursor: 'pointer',
}

export function SessionStatusActions({ sessionId }: { sessionId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function set(status: 'completed' | 'cancelled') {
    setError(null)
    start(async () => {
      const res = await setCoachingSessionStatusAction(sessionId, status)
      if (!res.ok) return setError(res.error)
      router.refresh()
    })
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: '6px' }}>
        <button disabled={pending} style={{ ...btn, borderColor: 'var(--status-green)', color: 'var(--status-green)' }} onClick={() => set('completed')}>
          Mark complete
        </button>
        <button disabled={pending} style={{ ...btn, borderColor: 'var(--alert)', color: 'var(--alert)' }} onClick={() => set('cancelled')}>
          Cancel
        </button>
      </div>
      {error && <div role="alert" style={{ color: 'var(--alert)', fontSize: '11px', marginTop: '4px' }}>{error}</div>}
    </div>
  )
}

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { assignReauditAction } from '@/lib/dm-coaching/actions'

const btn: React.CSSProperties = {
  padding: '6px 12px', fontSize: '12px', fontWeight: 500, borderRadius: 'var(--radius-sm)',
  borderWidth: '1px', borderStyle: 'solid', background: 'transparent', cursor: 'pointer',
}

export function AssignReauditButton({ auditId, agentName }: { auditId: string; agentName: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <div>
      <button
        disabled={pending}
        style={{ ...btn, borderColor: 'var(--highlight)', color: 'var(--highlight)' }}
        onClick={() => {
          if (!window.confirm(`Assign this ${agentName} call for a calibration re-audit? You'll score it yourself, hidden from the agent.`)) return
          setError(null)
          start(async () => {
            const res = await assignReauditAction(auditId)
            if (!res.ok) return setError(res.error)
            router.push(`/audits/${res.reauditId}`)
          })
        }}
      >
        {pending ? 'Assigning…' : 'Assign for re-audit'}
      </button>
      {error && <div role="alert" style={{ color: 'var(--alert)', fontSize: '11px', marginTop: '4px' }}>{error}</div>}
    </div>
  )
}

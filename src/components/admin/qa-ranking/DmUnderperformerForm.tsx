'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setDmUnderperformerDeductionAction } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'

export function DmUnderperformerForm({ current }: { current: number | null }) {
  const router = useRouter()
  const [value, setValue] = useState(String(current ?? ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const res = await setDmUnderperformerDeductionAction(Number(value))
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: '12px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
        Underperformer deduction (USD, per TS3P agent below their weekly floor)
        <input type="number" min={0} step={0.5} value={value} onChange={(e) => setValue(e.target.value)} style={{ ...inputStyle, width: '90px' }} />
      </label>
      <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save'}</button>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

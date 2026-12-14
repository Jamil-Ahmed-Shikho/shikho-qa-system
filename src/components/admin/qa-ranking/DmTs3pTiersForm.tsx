'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setDmTs3pTiersAction, type DmTs3pTierInput } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'

export function DmTs3pTiersForm({ current }: { current: DmTs3pTierInput[] }) {
  const router = useRouter()
  const [rows, setRows] = useState<DmTs3pTierInput[]>(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function update(i: number, field: 'monthlyMinRevUsd' | 'managerRatePct' | 'tlRatePct', value: string) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: Number(value) } : r)))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const res = await setDmTs3pTiersAction(rows)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit}>
      <div style={{ overflowX: 'auto', marginBottom: '10px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '4px 6px' }}>Vintage</th>
              <th style={{ textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '4px 6px' }}>Level</th>
              <th style={{ textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '4px 6px' }}>Monthly min. revenue (USD)</th>
              <th style={{ textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '4px 6px' }}>Manager rate %</th>
              <th style={{ textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '4px 6px' }}>TL rate % (not yet used)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.vintageLabel}-${r.level}`}>
                <td style={{ padding: '4px 6px', fontSize: '13px' }}>{r.vintageLabel}</td>
                <td style={{ padding: '4px 6px', fontSize: '13px' }}>{r.level}</td>
                <td style={{ padding: '4px 6px' }}>
                  <input type="number" min={0} step={1} value={r.monthlyMinRevUsd} onChange={(e) => update(i, 'monthlyMinRevUsd', e.target.value)} style={{ ...inputStyle, width: '110px' }} />
                </td>
                <td style={{ padding: '4px 6px' }}>
                  <input type="number" min={0} step={0.1} value={r.managerRatePct} onChange={(e) => update(i, 'managerRatePct', e.target.value)} style={{ ...inputStyle, width: '80px' }} />
                </td>
                <td style={{ padding: '4px 6px' }}>
                  <input type="number" min={0} step={0.1} value={r.tlRatePct} onChange={(e) => update(i, 'tlRatePct', e.target.value)} style={{ ...inputStyle, width: '80px' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save all'}</button>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)', marginLeft: '12px' }}>{error}</span>}
    </form>
  )
}

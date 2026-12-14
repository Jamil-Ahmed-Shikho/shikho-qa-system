'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setIncentivePayoutTiersAction, setDmPayoutTiersAction, type PayoutTierInput } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'
import type { PayoutTierRow } from '@/lib/qa-ranking/qa-ranking.service'

/** Shared editor for both Sales Coach's (qa_incentive_payout_tiers) and Deputy Manager's own
 *  (dm_payout_tiers) weekly payout tiers — independent dials, same shape, same screen. */
export function PayoutTiersForm({ kind, current, currency }: { kind: 'coach' | 'dm'; current: PayoutTierRow[]; currency: 'BDT' | 'USD' }) {
  const router = useRouter()
  const [rows, setRows] = useState<PayoutTierInput[]>(
    current.length > 0 ? current.map((t) => ({ tierMinScore: t.tierMinScore, revenueSharePct: t.revenueSharePct })) : [{ tierMinScore: 70, revenueSharePct: 0.1 }],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function update(i: number, patch: Partial<PayoutTierInput>) {
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)))
  }
  function addRow() {
    setRows((r) => [...r, { tierMinScore: 0, revenueSharePct: 0 }])
  }
  function removeRow(i: number) {
    setRows((r) => r.filter((_, idx) => idx !== i))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const action = kind === 'coach' ? setIncentivePayoutTiersAction : setDmPayoutTiersAction
    const res = await action(rows)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
        Weekly payout = this rate &times; the week&apos;s coached revenue, picked by whichever row&apos;s minimum score the Total Score clears (highest match wins). Below the lowest row&apos;s minimum, nothing is paid.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Total Score &ge;
              <input type="number" min={0} max={100} step={1} value={r.tierMinScore}
                onChange={(e) => update(i, { tierMinScore: Number(e.target.value) })} style={{ ...inputStyle, width: '72px' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Revenue share %
              <input type="number" min={0} step={0.01} value={r.revenueSharePct}
                onChange={(e) => update(i, { revenueSharePct: Number(e.target.value) })} style={{ ...inputStyle, width: '90px' }} />
            </label>
            <button type="button" onClick={() => removeRow(i)} disabled={rows.length <= 1}
              style={{ fontSize: '12px', color: 'var(--alert)', background: 'none', border: 'none', cursor: rows.length <= 1 ? 'not-allowed' : 'pointer', padding: '6px 4px' }}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
        <button type="button" onClick={addRow} style={{ fontSize: '12px', color: 'var(--brand)', background: 'none', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '6px 10px', cursor: 'pointer' }}>
          + Add tier
        </button>
        <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : `Save ${currency} tiers`}</button>
      </div>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

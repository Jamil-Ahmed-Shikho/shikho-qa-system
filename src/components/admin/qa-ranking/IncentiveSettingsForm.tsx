'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setIncentiveSettingsAction, type IncentiveSettingsInput } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'
import type { IncentiveSettings } from '@/lib/qa-ranking/qa-ranking.service'

export function IncentiveSettingsForm({ current }: { current: IncentiveSettings | null }) {
  const router = useRouter()
  const [values, setValues] = useState({
    eligibilityFloor: String(current?.eligibilityFloor ?? ''),
    trainerRevenueSharePct: String(current?.trainerRevenueSharePct ?? ''),
    dmPayoutRateL2Pct: String(current?.dmPayoutRateL2Pct ?? ''),
    dmPayoutRateL3Pct: String(current?.dmPayoutRateL3Pct ?? ''),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const input: IncentiveSettingsInput = {
      eligibilityFloor: Number(values.eligibilityFloor), trainerRevenueSharePct: Number(values.trainerRevenueSharePct),
      dmPayoutRateL2Pct: Number(values.dmPayoutRateL2Pct), dmPayoutRateL3Pct: Number(values.dmPayoutRateL3Pct),
    }
    setBusy(true)
    const res = await setIncentiveSettingsAction(input)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
        Eligibility floor is shared by Sales Coach and Trainer; the two TS3P rates below are the Deputy Manager&apos;s own revenue-share bands on their monthly TS3P revenue stream (separate from the weekly coaching tiers further down).
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Eligibility floor (Sales Coach + Trainer)
          <input type="number" min={0} max={100} step={1} value={values.eligibilityFloor}
            onChange={(e) => setValues((v) => ({ ...v, eligibilityFloor: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Trainer revenue share %
          <input type="number" min={0} step={0.1} value={values.trainerRevenueSharePct}
            onChange={(e) => setValues((v) => ({ ...v, trainerRevenueSharePct: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          DM TS3P rate, 75&ndash;99% of target
          <input type="number" min={0} step={0.1} value={values.dmPayoutRateL2Pct}
            onChange={(e) => setValues((v) => ({ ...v, dmPayoutRateL2Pct: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          DM TS3P rate, 100%+ of target
          <input type="number" min={0} step={0.1} value={values.dmPayoutRateL3Pct}
            onChange={(e) => setValues((v) => ({ ...v, dmPayoutRateL3Pct: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save settings'}</button>
      </div>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

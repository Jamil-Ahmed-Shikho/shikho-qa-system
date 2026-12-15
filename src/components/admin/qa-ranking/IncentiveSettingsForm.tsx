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
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const input: IncentiveSettingsInput = {
      eligibilityFloor: Number(values.eligibilityFloor), trainerRevenueSharePct: Number(values.trainerRevenueSharePct),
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
        Eligibility floor is shared by Sales Coach and Sales Recruitment &amp; Training; the revenue-share rate is Sales Recruitment &amp; Training&apos;s flat % of a resolved cohort&apos;s revenue. (The Deputy Manager&apos;s own TS3P rates are set by vintage/level further down, not here.)
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Eligibility floor (Sales Coach + Sales Recruitment &amp; Training)
          <input type="number" min={0} max={100} step={1} value={values.eligibilityFloor}
            onChange={(e) => setValues((v) => ({ ...v, eligibilityFloor: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Sales Recruitment &amp; Training revenue share %
          <input type="number" min={0} step={0.1} value={values.trainerRevenueSharePct}
            onChange={(e) => setValues((v) => ({ ...v, trainerRevenueSharePct: e.target.value }))} style={{ ...inputStyle, width: '90px' }} />
        </label>
        <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save settings'}</button>
      </div>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

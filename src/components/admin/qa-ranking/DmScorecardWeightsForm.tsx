'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setDmScorecardWeightsAction, type DmScorecardWeightsInput } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'
import type { DmScorecardWeights } from '@/lib/qa-ranking/qa-ranking.service'

const MAIN_FIELDS: { key: keyof Pick<DmScorecardWeightsInput, 'ts3pTarget' | 'zeroSellerCoaching' | 'pipCoaching' | 'reauditCompletion'>; label: string }[] = [
  { key: 'ts3pTarget', label: 'TS3P Revenue Target % (monthly, retired)' },
  { key: 'zeroSellerCoaching', label: 'Zero-Seller Coaching %' },
  { key: 'pipCoaching', label: 'PIP Coaching %' },
  { key: 'reauditCompletion', label: 'Re-Audit Completion %' },
]

export function DmScorecardWeightsForm({ current }: { current: DmScorecardWeights | null }) {
  const router = useRouter()
  const [values, setValues] = useState({
    ts3pTarget: String(current?.ts3pTarget ?? ''),
    zeroSellerCoaching: String(current?.zeroSellerCoaching ?? ''),
    pipCoaching: String(current?.pipCoaching ?? ''),
    reauditCompletion: String(current?.reauditCompletion ?? ''),
    eligibilityFloor: String(current?.eligibilityFloor ?? ''),
    coachingSessionWeight: String(current?.coachingSessionWeight ?? ''),
    coachingRecoveryWeight: String(current?.coachingRecoveryWeight ?? ''),
    reauditQuotaPerCoachWeekly: String(current?.reauditQuotaPerCoachWeekly ?? ''),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const mainSum = MAIN_FIELDS.reduce((acc, f) => acc + (Number(values[f.key]) || 0), 0)
  const mainSumOk = Math.abs(mainSum - 100) < 0.01
  const splitSum = (Number(values.coachingSessionWeight) || 0) + (Number(values.coachingRecoveryWeight) || 0)
  const splitOk = Math.abs(splitSum - 100) < 0.01

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!mainSumOk) { setError(`The four weights must add up to 100 — they currently add up to ${mainSum}.`); return }
    if (!splitOk) { setError(`Session-completion + recovery must add up to 100 — they currently add up to ${splitSum}.`); return }
    const input: DmScorecardWeightsInput = {
      ts3pTarget: Number(values.ts3pTarget), zeroSellerCoaching: Number(values.zeroSellerCoaching),
      pipCoaching: Number(values.pipCoaching), reauditCompletion: Number(values.reauditCompletion),
      eligibilityFloor: Number(values.eligibilityFloor), coachingSessionWeight: Number(values.coachingSessionWeight),
      coachingRecoveryWeight: Number(values.coachingRecoveryWeight), reauditQuotaPerCoachWeekly: Number(values.reauditQuotaPerCoachWeekly),
    }
    setBusy(true)
    const res = await setDmScorecardWeightsAction(input)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
          {MAIN_FIELDS.map((f) => (
            <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
              {f.label}
              <input type="number" min={0} max={100} step={1} value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
            </label>
          ))}
        </div>
        <div style={{ fontSize: '12px', color: mainSumOk ? 'var(--text-muted)' : 'var(--alert)', marginTop: '4px' }}>
          Current total: {mainSum}{!mainSumOk ? ' — must equal 100' : ''}
        </div>
      </div>
      <div>
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600, marginBottom: '6px' }}>
          Within each coaching parameter&apos;s own 100: how much is session-completion vs. recovery
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
            Session completion %
            <input type="number" min={0} max={100} step={1} value={values.coachingSessionWeight}
              onChange={(e) => setValues((v) => ({ ...v, coachingSessionWeight: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
            Recovery %
            <input type="number" min={0} max={100} step={1} value={values.coachingRecoveryWeight}
              onChange={(e) => setValues((v) => ({ ...v, coachingRecoveryWeight: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
            Eligibility floor
            <input type="number" min={0} max={100} step={1} value={values.eligibilityFloor}
              onChange={(e) => setValues((v) => ({ ...v, eligibilityFloor: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
            Re-audit quota / coach / week
            <input type="number" min={0} step={1} value={values.reauditQuotaPerCoachWeekly}
              onChange={(e) => setValues((v) => ({ ...v, reauditQuotaPerCoachWeekly: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
          </label>
          <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save weights'}</button>
        </div>
        <div style={{ fontSize: '12px', color: splitOk ? 'var(--text-muted)' : 'var(--alert)', marginTop: '4px' }}>
          Current total: {splitSum}{!splitOk ? ' — must equal 100' : ''}
        </div>
      </div>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

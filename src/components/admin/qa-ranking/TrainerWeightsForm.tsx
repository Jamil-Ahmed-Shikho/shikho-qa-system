'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { setTrainerWeightsAction, type TrainerWeightsInput } from '@/lib/qa-ranking/actions'
import { inputStyle, primaryBtn, disabledStyle } from '@/components/admin/users/styles'
import type { TrainerWeights } from '@/lib/qa-ranking/qa-ranking.service'

const FIELDS: { key: keyof TrainerWeightsInput; label: string }[] = [
  { key: 'certification', label: 'Certification %' },
  { key: 'revenue', label: 'Revenue Achievement %' },
  { key: 'discontinuation', label: 'Attrition (inverse) %' },
]

export function TrainerWeightsForm({ current }: { current: TrainerWeights | null }) {
  const router = useRouter()
  const [values, setValues] = useState<Record<keyof TrainerWeightsInput, string>>({
    certification: String(current?.certification ?? ''),
    revenue: String(current?.revenue ?? ''),
    discontinuation: String(current?.discontinuation ?? ''),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sum = FIELDS.reduce((acc, f) => acc + (Number(values[f.key]) || 0), 0)
  const sumOk = Math.abs(sum - 100) < 0.01

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!sumOk) { setError(`The three weights must add up to 100 — they currently add up to ${sum}.`); return }
    setBusy(true)
    const res = await setTrainerWeightsAction({
      certification: Number(values.certification), revenue: Number(values.revenue), discontinuation: Number(values.discontinuation),
    })
    setBusy(false)
    if (!res.ok) return setError(res.error)
    router.refresh()
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'flex-end' }}>
        {FIELDS.map((f) => (
          <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
            {f.label}
            <input type="number" min={0} max={100} step={1} value={values[f.key]}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={{ ...inputStyle, width: '72px' }} />
          </label>
        ))}
        <button type="submit" disabled={busy} style={{ ...primaryBtn, ...(busy ? disabledStyle : {}) }}>{busy ? 'Saving…' : 'Save weights'}</button>
      </div>
      <div style={{ fontSize: '12px', color: sumOk ? 'var(--text-muted)' : 'var(--alert)' }}>
        Current total: {sum}{!sumOk ? ' — must equal 100' : ''}
      </div>
      {error && <span role="alert" style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</span>}
    </form>
  )
}

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { validateBands, type BandInput } from '@/lib/quiz/badges'
import { saveBadgeBandsAction } from '@/lib/quiz/actions'
import { errorBox, ghostBtn, input, primaryBtn } from './ui'

export function BadgeEditor({ initial }: { initial: BandInput[] }) {
  const router = useRouter()
  const [bands, setBands] = useState<BandInput[]>(initial)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()

  const set = (i: number, patch: Partial<BandInput>) => { setSaved(false); setBands((b) => b.map((x, j) => (j === i ? { ...x, ...patch } : x))) }

  function save() {
    setError(null)
    const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent)
    const bad = validateBands(sorted)
    if (bad) { setError(bad); return }
    start(async () => {
      const r = await saveBadgeBandsAction(sorted)
      if (!r.ok) { setError(r.error); return }
      setBands(sorted); setSaved(true); router.refresh()
    })
  }

  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '12px' }}>{error}</div>}
      {saved && <div role="status" style={{ marginBottom: '12px', fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>Saved.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {bands.map((b, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 54px auto auto', gap: '10px', alignItems: 'center' }}>
            <input aria-label="Starts at percent" type="number" min={0} max={100} value={b.minPercent} onChange={(e) => set(i, { minPercent: Number(e.target.value) })} style={input} />
            <input aria-label="Badge name" value={b.label} maxLength={60} onChange={(e) => set(i, { label: e.target.value })} style={input} />
            <input aria-label="Badge colour" type="color" value={b.color} onChange={(e) => set(i, { color: e.target.value })} style={{ width: '54px', height: '38px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 2, background: 'var(--paper)' }} />
            <label style={{ fontSize: '12.5px', display: 'flex', gap: '5px', alignItems: 'center', whiteSpace: 'nowrap' }}>
              <input type="checkbox" checked={b.showOnLeaderboard} onChange={(e) => set(i, { showOnLeaderboard: e.target.checked })} /> On leaderboard
            </label>
            <button type="button" aria-label="Remove badge" style={ghostBtn} disabled={bands.length <= 1} onClick={() => { setSaved(false); setBands((x) => x.filter((_, j) => j !== i)) }}>✕</button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
        <button type="button" style={ghostBtn} disabled={bands.length >= 12} onClick={() => { setSaved(false); setBands((x) => [...x, { minPercent: 10, label: 'New badge', color: '#304090', showOnLeaderboard: false }]) }}>+ Add badge</button>
        <button type="button" style={primaryBtn} disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save badges'}</button>
      </div>
    </div>
  )
}

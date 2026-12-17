'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendPeriodReportAction } from '@/lib/quiz/report-actions'
import { errorBox, primaryBtn } from './ui'

export function SendPeriodReportButton({ period, disabled }: { period: string; disabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '10px' }}>{error}</div>}
      {done && <div role="status" style={{ marginBottom: '10px', fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>{done}</div>}
      <button type="button" style={{ ...primaryBtn, opacity: disabled ? 0.6 : 1 }} disabled={pending || disabled} onClick={() => {
        setError(null); setDone(null)
        start(async () => {
          const r = await sendPeriodReportAction(period)
          if (!r.ok) { setError(r.error); return }
          setDone(`${r.mode === 'test' ? 'Test email' : 'Report'} sent to ${r.to.length} address${r.to.length === 1 ? '' : 'es'}${r.cc.length ? ` (+${r.cc.length} in Cc)` : ''}.`)
          router.refresh()
        })
      }}>{pending ? 'Sending…' : 'Send this report'}</button>
    </div>
  )
}

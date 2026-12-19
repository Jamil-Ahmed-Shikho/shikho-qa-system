'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendDayReportAction } from '@/lib/quiz/report-actions'
import { errorBox, primaryBtn } from './ui'

export function SendReportButton({ date, closed, sentBefore }: { date: string; closed: boolean; sentBefore: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '10px' }}>{error}</div>}
      {done && <div role="status" style={{ marginBottom: '10px', fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>{done}</div>}
      <button type="button" style={{ ...primaryBtn, opacity: closed ? 1 : 0.6 }} disabled={pending || !closed} onClick={() => {
        if (sentBefore && !confirm('This report was already sent. Send it again?')) return
        setError(null); setDone(null)
        start(async () => {
          const r = await sendDayReportAction(date)
          if (!r.ok) { setError(r.error); return }
          setDone(`${r.mode === 'test' ? 'Test email' : 'Report'} sent to ${r.to.length} address${r.to.length === 1 ? '' : 'es'}${r.cc.length ? ` (+${r.cc.length} in Cc)` : ''}.`)
          router.refresh()
        })
      }}>{pending ? 'Sending…' : sentBefore ? 'Send report again' : 'Send report'}</button>
      {!closed && <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0 0' }}>Available once the last quiz of the day closes, so absences are final.</p>}
    </div>
  )
}

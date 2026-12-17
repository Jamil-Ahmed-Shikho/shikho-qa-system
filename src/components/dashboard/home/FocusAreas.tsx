'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { FailedParameter } from '@/lib/agents/agent-dashboard.service'

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(iso))

/** "What to work on": each rubric item that cost the most points, with what the auditors actually wrote about it. */
export function FocusAreas({ items, auditsInWindow }: { items: FailedParameter[]; auditsInWindow: number }) {
  const [open, setOpen] = useState<string | null>(items[0]?.parameterId ?? null)
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {items.map((p, i) => {
        const isOpen = open === p.parameterId
        return (
          <div key={p.parameterId} style={{ borderTop: i === 0 ? 'none' : '1px solid var(--border)', padding: '10px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: '120px', fontSize: '14px', fontWeight: 600 }}>{p.name}</span>
              <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>missed in {p.failCount} of {auditsInWindow} audits</span>
              <button type="button" onClick={() => setOpen(isOpen ? null : p.parameterId)} aria-expanded={isOpen}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', fontWeight: 600, fontSize: '13px', fontFamily: 'inherit', padding: 0 }}>
                {isOpen ? 'Hide tips' : 'See tips'}
              </button>
            </div>
            {isOpen && (
              <div style={{ background: 'var(--brand-light)', borderRadius: 'var(--radius-md)', padding: '12px 14px', marginTop: '8px' }}>
                {p.tips.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>Your auditors haven&apos;t written a note on this one yet. Open your audits to see where it was marked.</p>
                ) : (
                  <>
                    <div style={{ fontSize: '12.5px', fontWeight: 600, marginBottom: '6px' }}>What your auditors said</div>
                    {p.tips.map((t) => (
                      <p key={t.auditId} style={{ margin: '0 0 6px', fontSize: '13px', overflowWrap: 'anywhere' }}>
                        “{t.feedback}” <span style={{ color: 'var(--text-muted)' }}>— {t.auditorName ?? 'Auditor'}, {shortDate(t.submittedAt)}</span>
                      </p>
                    ))}
                    <Link href={`/my-audits/${p.tips[0].auditId}`} style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand)', textDecoration: 'none' }}>See that audit →</Link>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

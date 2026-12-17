'use client'

import { useState } from 'react'

/** Two tabs on the frontline home: Call quality | Quizzes. Both panels are rendered by the server; this only switches which one shows. */
export function HomeTabs({ quality, quizzes, startOn = 'quality' }: { quality: React.ReactNode; quizzes: React.ReactNode; startOn?: 'quality' | 'quizzes' }) {
  const [tab, setTab] = useState<'quality' | 'quizzes'>(startOn)
  const btn = (id: 'quality' | 'quizzes', label: string) => (
    <button
      type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      style={{
        flex: 1, padding: '11px 12px', border: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: 'inherit',
        borderRadius: 'var(--radius-md)', background: tab === id ? 'var(--brand)' : 'transparent', color: tab === id ? 'white' : 'var(--brand)',
      }}
    >{label}</button>
  )
  return (
    <div>
      <div role="tablist" style={{ display: 'flex', gap: '4px', padding: '4px', background: 'var(--brand-light)', borderRadius: 'var(--radius-lg)', marginBottom: '14px' }}>
        {btn('quality', 'Call quality')}{btn('quizzes', 'Quizzes')}
      </div>
      <div role="tabpanel">{tab === 'quality' ? quality : quizzes}</div>
    </div>
  )
}

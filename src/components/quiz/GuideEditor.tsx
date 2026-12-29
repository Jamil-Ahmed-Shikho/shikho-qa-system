'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MAX_GUIDE_CHARS } from '@/lib/quiz/sources'
import { saveQuestionGuideAction } from '@/lib/quiz/sources-actions'
import { useUnsavedGuard } from '@/lib/ui/use-unsaved'
import { card, errorBox, input, label, primaryBtn } from './ui'

export function GuideEditor({ body, savedAt }: { body: string; savedAt: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [text, setText] = useState(body)
  const [error, setError] = useState<string | null>(null)
  const dirty = text.trim() !== body
  useUnsavedGuard(dirty)

  function save() {
    setError(null)
    start(async () => {
      const r = await saveQuestionGuideAction(text)
      if (!r.ok) { setError(r.error); return }
      router.refresh()
    })
  }

  return (
    <div style={card}>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '12px' }}>{error}</div>}
      <label style={label} htmlFor="guide">Rules, one per line ({text.length.toLocaleString()} of {MAX_GUIDE_CHARS.toLocaleString()} characters)</label>
      <textarea id="guide" style={{ ...input, minHeight: '320px', marginBottom: '12px', fontFamily: 'inherit' }} value={text} maxLength={MAX_GUIDE_CHARS} onChange={(e) => setText(e.target.value)}
        placeholder={'Ask about real situations with a student or guardian, not dates or page numbers.\nWrong options should be mistakes an agent could really make.'} />
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={primaryBtn} disabled={pending || !dirty} onClick={save}>{pending ? 'Saving…' : 'Save guide'}</button>
        <span role="status" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{dirty ? 'Not saved yet' : savedAt ? `Saved ${savedAt}` : 'No rules saved yet'}</span>
      </div>
    </div>
  )
}

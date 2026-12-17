'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { getSupabaseClient } from '@/lib/supabase/client'
import { TEAM_NAMES } from '@/types/database.types'
import { createMistakeSourceAction, createTextSourceAction } from '@/lib/quiz/sources-actions'
import { card, errorBox, input, label, primaryBtn } from './ui'

type Tab = 'pdf' | 'text' | 'mistakes'

export function NewSourceForms() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('pdf')
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [tags, setTags] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [days, setDays] = useState(1)
  const [team, setTeam] = useState('')
  const working = pending || busy

  const tabBtn = (t: Tab, text: string) => (
    <button type="button" onClick={() => { setTab(t); setError(null) }} style={{ padding: '7px 16px', fontSize: '13.5px', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-pill)', cursor: 'pointer', background: tab === t ? 'var(--brand)' : 'var(--brand-light)', color: tab === t ? 'white' : 'var(--brand)' }}>{text}</button>
  )

  async function uploadPdf() {
    setError(null)
    if (!file) { setError('Choose a PDF file.'); return }
    if (file.size > 5 * 1024 * 1024) { setError('That PDF is over 5 MB. Split it, or paste the text instead.'); return }
    setBusy(true)
    try {
      const call = async (payload: object) => {
        const res = await fetch('/api/quizzes/sources/upload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
        return res.json().catch(() => ({ ok: false, error: 'The upload failed. Try again.' }))
      }
      const prep = await call({ step: 'prepare' })
      if (!prep.ok) { setError(prep.error); return }
      const up = await getSupabaseClient().storage.from('quiz-sources').uploadToSignedUrl(prep.path, prep.token, file, { contentType: 'application/pdf' })
      if (up.error) { setError('The file could not be uploaded. Check your connection and try again.'); return }
      const r = await call({ step: 'process', path: prep.path, title: title || file.name.replace(/\.pdf$/i, ''), topic, tags, name: file.name })
      if (!r.ok) { setError(r.error); return }
      router.push(`/quizzes/sources/${r.id}`)
    } catch { setError('The upload failed. Check your connection and try again.') } finally { setBusy(false) }
  }

  function submitText() {
    setError(null)
    start(async () => {
      const r = await createTextSourceAction({ title, text, topic, tags })
      if (!r.ok) { setError(r.error); return }
      router.push(`/quizzes/sources/${r.id}`)
    })
  }

  function submitMistakes() {
    setError(null)
    start(async () => {
      const r = await createMistakeSourceAction(days, team || null, title)
      if (!r.ok) { setError(r.error); return }
      router.push(`/quizzes/sources/${r.id}`)
    })
  }

  return (
    <div style={card}>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        {tabBtn('pdf', 'Upload a PDF')}{tabBtn('text', 'Paste text')}{tabBtn('mistakes', 'From top mistakes')}
      </div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '12px' }}>{error}</div>}

      <label style={label}>Title</label>
      <input style={{ ...input, marginBottom: '12px' }} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder={tab === 'mistakes' ? 'Optional — e.g. Top mistakes, 16 Dec' : 'e.g. Class 9 Humanities — product sheet'} />

      {tab === 'pdf' && (
        <>
          <label style={label}>PDF file (up to 5 MB — read by AI, so odd fonts, Bangla and scans work too)</label>
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ marginBottom: '12px', fontSize: '14px' }} />
        </>
      )}
      {tab === 'text' && (
        <>
          <label style={label}>Text (a WhatsApp post, a script, a notice…)</label>
          <textarea style={{ ...input, minHeight: '180px', marginBottom: '12px' }} value={text} onChange={(e) => setText(e.target.value)} />
        </>
      )}
      {tab === 'mistakes' && (
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div>
            <label style={label}>Look back</label>
            <select style={input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={1}>Today (since midnight)</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
            </select>
          </div>
          <div>
            <label style={label}>Team</label>
            <select style={input} value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="">All teams</option>
              {TEAM_NAMES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <p style={{ flexBasis: '100%', fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
            Builds a source from the rubric parameters agents failed most, with the Sales Coach&apos;s remarks. Names, phone numbers, emails and links are removed. You review and can edit the text before approving.
          </p>
        </div>
      )}

      {tab !== 'mistakes' && (
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
          <div style={{ flex: 1, minWidth: '180px' }}><label style={label}>Topic (optional)</label><input style={input} value={topic} maxLength={100} onChange={(e) => setTopic(e.target.value)} /></div>
          <div style={{ flex: 1, minWidth: '180px' }}><label style={label}>Tags (comma-separated)</label><input style={input} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="class 9, offer, script" /></div>
        </div>
      )}

      <button type="button" style={primaryBtn} disabled={working} onClick={tab === 'pdf' ? uploadPdf : tab === 'text' ? submitText : submitMistakes}>
        {working ? 'Working…' : tab === 'pdf' ? 'Upload and read' : tab === 'text' ? 'Save as draft' : 'Build from mistakes'}
      </button>
    </div>
  )
}

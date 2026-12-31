'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { buildClaudePrompt, MAX_GENERATE, MIN_GENERATE, type GenerationExtras, type QuizSource } from '@/lib/quiz/sources'
import type { QuizLanguage } from '@/lib/quiz/types'
import { deleteSourceAction, generateWithGeminiAction, importQuestionsJsonAction, setSourceStatusAction, updateSourceAction } from '@/lib/quiz/sources-actions'
import { card, dangerBtn, errorBox, ghostBtn, input, label, primaryBtn } from './ui'

export function SourceEditor({ source, aiReady, extras }: { source: QuizSource; aiReady: boolean; extras: GenerationExtras }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [title, setTitle] = useState(source.title)
  const [text, setText] = useState(source.body_text)
  const [topic, setTopic] = useState(source.topic ?? '')
  const [tags, setTags] = useState(source.tags.join(', '))
  const [validUntil, setValidUntil] = useState(source.valid_until ?? '')
  const [count, setCount] = useState<number>(MIN_GENERATE)
  const [language, setLanguage] = useState<QuizLanguage>('en')
  const [pasted, setPasted] = useState('')
  const dirty = title !== source.title || text !== source.body_text || topic !== (source.topic ?? '') || tags !== source.tags.join(', ') || validUntil !== (source.valid_until ?? '')
  const editable = source.status !== 'archived'

  function run(fn: () => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, done?: (r: Record<string, unknown>) => void) {
    setError(null); setNote(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) { setError(r.error ?? 'Something went wrong.'); return }
      done?.(r); router.refresh()
    })
  }
  const save = () => updateSourceAction(source.id, { title, text, topic, tags, validUntil })
  const added = (r: Record<string, unknown>) => setNote(`Added ${r.added} draft question${r.added === 1 ? '' : 's'} to the bank${Number(r.skipped) ? ` (${r.skipped} skipped — unusable or already there)` : ''}. Review and approve them in the question bank.`)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {error && <div role="alert" style={errorBox}>{error}</div>}
      {note && <div role="status" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>{note}</div>}

      <div style={card}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 4px' }}>1. Review and clean the text</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
          {source.kind === 'pdf' ? `Read from ${source.original_name ?? 'the PDF'}. ` : ''}Remove headers, footers, prices that will change, and anything that shouldn&apos;t become a question. Questions are made only from this text.
        </p>
        <label style={label}>Title</label>
        <input style={{ ...input, marginBottom: '10px' }} value={title} maxLength={150} disabled={!editable} onChange={(e) => setTitle(e.target.value)} />
        <label style={label}>Text ({text.length.toLocaleString()} characters)</label>
        <textarea style={{ ...input, minHeight: '260px', marginBottom: '10px', fontFamily: 'inherit' }} value={text} disabled={!editable} onChange={(e) => setText(e.target.value)} />
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '160px' }}><label style={label}>Topic</label><input style={input} value={topic} maxLength={100} disabled={!editable} onChange={(e) => setTopic(e.target.value)} /></div>
          <div style={{ flex: 1, minWidth: '160px' }}><label style={label}>Tags</label><input style={input} value={tags} disabled={!editable} onChange={(e) => setTags(e.target.value)} /></div>
          <div style={{ minWidth: '170px' }}><label style={label}>Valid until (optional)</label><input type="date" style={input} value={validUntil} disabled={!editable} onChange={(e) => setValidUntil(e.target.value)} /></div>
        </div>
        <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0 0' }}>After the valid-until date the source is archived automatically, along with its draft and approved questions (except ones already in a published quiz).</p>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '14px' }}>
          {editable && <button type="button" style={ghostBtn} disabled={pending || !dirty} onClick={() => run(save, () => setNote('Saved.'))}>Save changes</button>}
          {source.status === 'draft' && <button type="button" style={primaryBtn} disabled={pending} onClick={() => run(async () => { const s = dirty ? await save() : { ok: true as const }; if (!s.ok) return s; return setSourceStatusAction(source.id, 'active') }, () => setNote('Approved — you can generate questions now.'))}>Approve source</button>}
          {source.status === 'active' && <button type="button" style={dangerBtn} disabled={pending} onClick={() => { if (confirm('Archive this source? Its questions are archived too and will not be used in new quizzes. Re-activating it brings them back.')) run(() => setSourceStatusAction(source.id, 'archived')) }}>Archive</button>}
          {source.status === 'archived' && <button type="button" style={ghostBtn} disabled={pending} onClick={() => run(() => setSourceStatusAction(source.id, 'active'))}>Re-activate</button>}
          {source.status === 'draft' && <button type="button" style={dangerBtn} disabled={pending} onClick={() => { if (confirm('Delete this draft source?')) run(() => deleteSourceAction(source.id), () => router.push('/quizzes/sources')) }}>Delete draft</button>}
        </div>
      </div>

      {source.status === 'active' && (
        <div style={card}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 4px' }}>2. Make questions</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 12px' }}>Questions land in the question bank as drafts. You approve them there before they can be used in a quiz. You may get fewer than you ask for if the text has less to ask about.</p>
          {dirty && <p style={{ fontSize: '13px', color: 'var(--alert)', margin: '0 0 10px' }}>You have unsaved text changes — save them first so questions use the cleaned text.</p>}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '14px' }}>
            <div><label style={label}>How many ({MIN_GENERATE}–{MAX_GENERATE})</label><input type="number" min={MIN_GENERATE} max={MAX_GENERATE} style={{ ...input, width: '90px' }} value={count} onChange={(e) => setCount(Number(e.target.value))} /></div>
            <div><label style={label}>Language</label><select style={input} value={language} onChange={(e) => setLanguage(e.target.value as QuizLanguage)}><option value="en">English</option><option value="bn">Bangla</option></select></div>
            <button type="button" style={primaryBtn} disabled={pending || dirty || !aiReady} onClick={() => run(() => generateWithGeminiAction(source.id, count, language), added)}>{pending ? 'Working…' : 'Generate with Gemini'}</button>
          </div>
          {!aiReady && <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 12px' }}>Gemini isn&apos;t set up yet (no API key on the server). Use the Claude route below — it needs no key.</p>}

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
            <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '6px' }}>Or use Claude (free, no key)</div>
            <ol style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 10px', paddingLeft: '20px' }}>
              <li>Copy the prompt and paste it into Claude.</li>
              <li>Paste Claude&apos;s reply (the JSON list) below and add it.</li>
            </ol>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <button type="button" style={ghostBtn} disabled={dirty} onClick={async () => { await navigator.clipboard.writeText(buildClaudePrompt(text, count, language, source.kind, extras)); setNote('Prompt copied — paste it into Claude.') }}>Copy prompt for Claude</button>
            </div>
            <textarea aria-label="Claude's reply" style={{ ...input, minHeight: '110px', marginBottom: '10px' }} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste Claude's JSON reply here" />
            <button type="button" style={primaryBtn} disabled={pending || !pasted.trim()} onClick={() => run(() => importQuestionsJsonAction(source.id, pasted, language), (r) => { added(r); setPasted('') })}>Add these questions</button>
          </div>
        </div>
      )}
    </div>
  )
}

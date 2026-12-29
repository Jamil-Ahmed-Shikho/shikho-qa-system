'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { deleteQuestionAction, deleteQuestionsAction, setQuestionsStatusAction, saveQuestionAction, setQuestionStatusAction } from '@/lib/quiz/actions'
import type { QuestionInput, QuestionStatus, QuizQuestion } from '@/lib/quiz/types'
import { card, dangerBtn, errorBox, ghostBtn, input, label, Pill, primaryBtn } from './ui'

const blank = (): QuestionInput => ({ questionText: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', language: 'en', topic: '', status: 'draft' })
const STATUS_STYLE: Record<QuestionStatus, { bg: string; color: string; text: string }> = {
  draft: { bg: 'var(--highlight-light)', color: 'var(--text-primary)', text: 'Draft' },
  approved: { bg: '#E5F5EC', color: 'var(--status-green)', text: 'Approved' },
  archived: { bg: 'var(--surface-1)', color: 'var(--text-muted)', text: 'Archived' },
}

export function QuestionBank({ questions }: { questions: QuizQuestion[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [form, setForm] = useState<QuestionInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<QuestionStatus | 'all'>('approved')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [note, setNote] = useState<string | null>(null)

  const counts = { approved: 0, draft: 0, archived: 0, all: 0 }
  for (const q of questions) { counts[q.status]++; if (q.status !== 'archived') counts.all++ }
  const shown = questions.filter((q) => (tab === 'all' ? q.status !== 'archived' : q.status === tab))
  const pickedShown = shown.filter((q) => picked.has(q.id))
  const allTicked = shown.length > 0 && pickedShown.length === shown.length
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const ids = pickedShown.map((q) => q.id)
  function bulkStatus(status: QuestionStatus) {
    setNote(null)
    run(() => setQuestionsStatusAction(ids, status), () => { setPicked(new Set()); setNote(`${ids.length} question${ids.length === 1 ? '' : 's'} updated.`) })
  }
  function bulkDelete() {
    if (!confirm(`Delete ${ids.length} question${ids.length === 1 ? '' : 's'}? This can't be undone. (Questions already used in a quiz are kept — archive those instead.)`)) return
    setNote(null)
    setError(null)
    start(async () => {
      const r = await deleteQuestionsAction(ids)
      if (!r.ok) { setError(r.error); return }
      setPicked(new Set())
      setNote(`${r.deleted} deleted${r.kept ? `, ${r.kept} kept because a quiz uses them (archive those instead)` : ''}.`)
      router.refresh()
    })
  }

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) { setError(r.error ?? 'Something went wrong.'); return }
      after?.()
      router.refresh()
    })
  }

  function edit(q: QuizQuestion) {
    setForm({ id: q.id, questionText: q.question_text, options: [...q.options], correctIndex: q.correct_index, explanation: q.explanation ?? '', language: q.language, topic: q.topic ?? '', status: q.status })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '12px' }}>{error}</div>}

      {!form ? (
        <button style={{ ...primaryBtn, marginBottom: '16px' }} onClick={() => setForm(blank())}>+ Add a question</button>
      ) : (
        <div style={{ ...card, marginBottom: '18px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 12px' }}>{form.id ? 'Edit question' : 'New question'}</h2>
          <label style={label} htmlFor="qtext">Question</label>
          <textarea id="qtext" rows={3} style={{ ...input, marginBottom: '12px' }} value={form.questionText} maxLength={600} onChange={(e) => setForm({ ...form, questionText: e.target.value })} />

          <div style={label}>Options — tick the correct one</div>
          {form.options.map((o, i) => (
            <div key={i} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '7px' }}>
              <input type="radio" name="correct" aria-label={`Option ${i + 1} is correct`} checked={form.correctIndex === i} onChange={() => setForm({ ...form, correctIndex: i })} />
              <input style={input} value={o} placeholder={`Option ${i + 1}`} onChange={(e) => { const opts = [...form.options]; opts[i] = e.target.value; setForm({ ...form, options: opts }) }} />
              {form.options.length > 2 && (
                <button type="button" style={dangerBtn} aria-label={`Remove option ${i + 1}`} onClick={() => {
                  const opts = form.options.filter((_, k) => k !== i)
                  setForm({ ...form, options: opts, correctIndex: form.correctIndex === i ? 0 : form.correctIndex > i ? form.correctIndex - 1 : form.correctIndex })
                }}>✕</button>
              )}
            </div>
          ))}
          {form.options.length < 6 && <button type="button" style={{ ...ghostBtn, marginBottom: '12px' }} onClick={() => setForm({ ...form, options: [...form.options, ''] })}>+ Add option</button>}

          <label style={label} htmlFor="qexp">Explanation (shown in the answer review)</label>
          <textarea id="qexp" rows={2} style={{ ...input, marginBottom: '12px' }} value={form.explanation} maxLength={600} onChange={(e) => setForm({ ...form, explanation: e.target.value })} />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '14px' }}>
            <div><label style={label} htmlFor="qlang">Language</label>
              <select id="qlang" style={input} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as 'bn' | 'en' })}><option value="en">English</option><option value="bn">বাংলা (Bangla)</option></select></div>
            <div><label style={label} htmlFor="qtopic">Topic (optional)</label>
              <input id="qtopic" style={input} value={form.topic} maxLength={100} placeholder="e.g. Class 7 offer" onChange={(e) => setForm({ ...form, topic: e.target.value })} /></div>
            <div><label style={label} htmlFor="qstatus">Status</label>
              <select id="qstatus" style={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as QuestionStatus })}>
                <option value="draft">Draft (not usable yet)</option><option value="approved">Approved (can be used in a quiz)</option></select></div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button style={primaryBtn} disabled={pending} onClick={() => run(() => saveQuestionAction(form), () => setForm(null))}>{pending ? 'Saving…' : 'Save question'}</button>
            <button style={ghostBtn} disabled={pending} onClick={() => { setForm(null); setError(null) }}>Cancel</button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }} role="tablist" aria-label="Question status">
        {(['approved', 'draft', 'all', 'archived'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setPicked(new Set()); setNote(null) }} style={{ padding: '6px 14px', fontSize: '13px', fontWeight: tab === t ? 600 : 400, border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-pill)', background: tab === t ? 'var(--brand)' : 'var(--surface-1)', color: tab === t ? 'white' : 'var(--text-secondary)' }}>
            {t[0].toUpperCase() + t.slice(1)} ({counts[t]})
          </button>
        ))}
      </div>

      {note && <div role="status" style={{ marginBottom: '10px', fontSize: '14px', fontWeight: 600, color: 'var(--status-green)' }}>{note}</div>}
      {shown.length > 0 && (
        <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px', marginBottom: '10px', background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}>
            <input type="checkbox" checked={allTicked} onChange={() => setPicked(allTicked ? new Set() : new Set(shown.map((q) => q.id)))} />
            {pickedShown.length > 0 ? `${pickedShown.length} selected` : `Select all ${shown.length} shown`}
          </label>
          {pickedShown.length > 0 && (
            <>
              {pickedShown.some((q) => q.status !== 'approved') && <button style={primaryBtn} disabled={pending} onClick={() => bulkStatus('approved')}>Approve selected</button>}
              {pickedShown.some((q) => q.status === 'approved') && <button style={ghostBtn} disabled={pending} onClick={() => bulkStatus('draft')}>Back to draft</button>}
              {pickedShown.some((q) => q.status !== 'archived') && <button style={ghostBtn} disabled={pending} onClick={() => bulkStatus('archived')}>Archive selected</button>}
              <button style={dangerBtn} disabled={pending} onClick={bulkDelete}>Delete selected</button>
            </>
          )}
        </div>
      )}

      {shown.length === 0 && <div style={{ ...card, textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>No {tab === 'all' ? '' : tab} questions yet.</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {shown.map((q) => {
          const s = STATUS_STYLE[q.status]
          return (
            <div key={q.id} style={{ ...card, outline: picked.has(q.id) ? '2px solid var(--brand)' : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'flex-start' }}>
                <input type="checkbox" aria-label="Select this question" checked={picked.has(q.id)} onChange={() => toggle(q.id)} style={{ marginTop: '5px', width: '17px', height: '17px', flexShrink: 0 }} />
                <div style={{ fontSize: '15px', fontWeight: 600, overflowWrap: 'anywhere', flex: 1 }}>{q.question_text}</div>
                <Pill bg={s.bg} color={s.color}>{s.text}</Pill>
              </div>
              <ol style={{ margin: '8px 0 6px', paddingLeft: '20px', fontSize: '14px' }}>
                {q.options.map((o, i) => <li key={i} style={{ color: i === q.correct_index ? 'var(--status-green)' : 'var(--text-secondary)', fontWeight: i === q.correct_index ? 600 : 400 }}>{o}{i === q.correct_index ? '  ✓' : ''}</li>)}
              </ol>
              {q.explanation && <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginBottom: '6px' }}>Why: {q.explanation}</div>}
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>{q.language === 'bn' ? 'বাংলা' : 'English'}{q.topic ? ` · ${q.topic}` : ''}</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button style={ghostBtn} disabled={pending} onClick={() => edit(q)}>Edit</button>
                {q.status !== 'approved' && <button style={ghostBtn} disabled={pending} onClick={() => run(() => setQuestionStatusAction(q.id, 'approved'))}>Approve</button>}
                {q.status === 'approved' && <button style={ghostBtn} disabled={pending} onClick={() => run(() => setQuestionStatusAction(q.id, 'draft'))}>Back to draft</button>}
                {q.status !== 'archived' && <button style={ghostBtn} disabled={pending} onClick={() => run(() => setQuestionStatusAction(q.id, 'archived'))}>Archive</button>}
                <button style={dangerBtn} disabled={pending} onClick={() => { if (confirm('Delete this question? (Questions already used in a quiz can only be archived.)')) run(() => deleteQuestionAction(q.id)) }}>Delete</button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

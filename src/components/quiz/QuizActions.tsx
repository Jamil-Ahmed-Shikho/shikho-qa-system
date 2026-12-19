'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cancelQuizAction, deleteQuizDraftAction, publishQuizAction, setQuizManagerAction, unpublishQuizAction } from '@/lib/quiz/actions'
import { dangerBtn, errorBox, ghostBtn, primaryBtn } from './ui'

export function QuizActions({ id, status }: { id: string; status: 'draft' | 'published' | 'cancelled' }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  function run(fn: () => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, done: (r: Record<string, unknown>) => void) {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) { setError(r.error ?? 'Something went wrong.'); return }
      done(r)
    })
  }

  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '10px' }}>{error}</div>}
      {note && <div role="status" style={{ marginBottom: '10px', fontSize: '14px', color: 'var(--status-green)', fontWeight: 600 }}>{note}</div>}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        {status === 'draft' && (
          <>
            <button style={primaryBtn} disabled={pending} onClick={() => {
              if (!confirm('Publish this quiz? Once published its audience, window and questions can\'t be edited.')) return
              run(() => publishQuizAction(id), (r) => { setNote(`Published — ${r.audience} agents can take it.`); router.refresh() })
            }}>{pending ? 'Working…' : 'Publish quiz'}</button>
            <button style={dangerBtn} disabled={pending} onClick={() => {
              if (!confirm('Delete this draft?')) return
              run(() => deleteQuizDraftAction(id), () => { router.push('/quizzes'); router.refresh() })
            }}>Delete draft</button>
          </>
        )}
        {status === 'published' && (
          <button style={ghostBtn} disabled={pending} onClick={() => {
            if (!confirm('Move back to draft so you can change it? Publish it again when done. (Only possible before it opens.)')) return
            run(() => unpublishQuizAction(id), () => router.refresh())
          }}>Back to draft</button>
        )}
        {status === 'published' && (
          <button style={dangerBtn} disabled={pending} onClick={() => {
            if (!confirm('Cancel this quiz? Agents who haven\'t started will no longer be able to.')) return
            run(() => cancelQuizAction(id), () => router.refresh())
          }}>Cancel quiz</button>
        )}
      </div>
    </div>
  )
}

export function QuizManagersPanel({ people }: { people: { id: string; name: string; team_name: string | null; role: string; can_manage_quizzes: boolean }[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const granted = people.filter((p) => p.can_manage_quizzes)
  const matches = q.trim().length >= 2 ? people.filter((p) => !p.can_manage_quizzes && p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : []

  function change(id: string, on: boolean) {
    setError(null)
    start(async () => {
      const r = await setQuizManagerAction(id, on)
      if (!r.ok) { setError(r.error); return }
      setQ('')
      router.refresh()
    })
  }

  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '8px' }}>{error}</div>}
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 8px' }}>Super Admin and Deputy Manager can always manage quizzes. These people can too:</p>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
        {granted.length === 0 && <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No one else yet.</span>}
        {granted.map((p) => (
          <span key={p.id} style={{ display: 'inline-flex', gap: '8px', alignItems: 'center', padding: '4px 6px 4px 12px', fontSize: '13px', background: 'var(--brand-light)', color: 'var(--brand)', borderRadius: 'var(--radius-pill)' }}>
            {p.name}
            <button aria-label={`Remove quiz access for ${p.name}`} disabled={pending} onClick={() => change(p.id, false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--brand)', fontSize: '14px' }}>✕</button>
          </span>
        ))}
      </div>
      <input aria-label="Search staff to give quiz access" placeholder="Search staff by name to add…" value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '8px 10px', fontSize: '13px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', width: '260px', maxWidth: '100%', background: 'var(--paper)', color: 'var(--text-primary)' }} />
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
        {matches.map((p) => <button key={p.id} style={ghostBtn} disabled={pending} onClick={() => change(p.id, true)}>+ {p.name} ({p.role.replace('_', ' ')})</button>)}
      </div>
    </div>
  )
}

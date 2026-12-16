'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { saveAnswerAction, submitQuizAction } from '@/lib/quiz/actions'
import type { AttemptView } from '@/lib/quiz/types'
import { card, errorBox, primaryBtn } from './ui'

/**
 * The quiz-taking screen. The countdown only DISPLAYS the time — the server enforces it
 * (answers saved after the deadline are refused, an expired attempt is closed by the database),
 * so closing the tab or changing the clock cannot buy extra time. The remaining time is computed from the
 * server's own clock at load, not the device's.
 */
export function QuizRunner({ view }: { view: AttemptView }) {
  const router = useRouter()
  const [answers, setAnswers] = useState<Record<string, number | null>>(() => Object.fromEntries(view.questions.map((q) => [q.id, q.selected])))
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const offset = useRef(new Date(view.server_now).getTime() - Date.now()) // server clock − device clock
  const deadline = new Date(view.deadline_at).getTime()
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((deadline - (Date.now() + offset.current)) / 1000)))
  const done = useRef(false)

  const finish = useCallback(async () => {
    if (done.current) return
    done.current = true
    setSubmitting(true)
    const r = await submitQuizAction(view.attempt_id)
    if (!r.ok) { done.current = false; setSubmitting(false); setError(r.error); return }
    router.refresh()
  }, [router, view.attempt_id])

  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((deadline - (Date.now() + offset.current)) / 1000))
      setLeft(s)
      if (s === 0) { clearInterval(t); void finish() }
    }, 500)
    return () => clearInterval(t)
  }, [deadline, finish])

  async function pick(qid: string, idx: number) {
    setAnswers((a) => ({ ...a, [qid]: idx }))
    const r = await saveAnswerAction(view.attempt_id, qid, idx)
    if (!r.ok) setError(r.error)
  }

  const answered = Object.values(answers).filter((v) => v !== null).length
  const mm = String(Math.floor(left / 60)).padStart(2, '0')
  const ss = String(left % 60).padStart(2, '0')
  const urgent = left <= 60

  return (
    <div>
      <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 16px', marginBottom: '16px', background: urgent ? 'var(--alert)' : 'var(--brand)', color: 'white', borderRadius: 'var(--radius-md)' }}>
        <div style={{ fontSize: '14px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{view.title}</div>
        <div aria-live="off" style={{ fontSize: '22px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{mm}:{ss}</div>
      </div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '12px' }}>{error}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {view.questions.map((q, n) => (
          <fieldset key={q.id} style={{ ...card, margin: 0 }}>
            <legend style={{ padding: '0 6px', fontSize: '12px', color: 'var(--text-muted)' }}>Question {n + 1} of {view.questions.length}</legend>
            <div style={{ fontSize: '16px', fontWeight: 600, marginBottom: '10px', overflowWrap: 'anywhere' }}>{q.text}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {q.options.map((o, i) => {
                const on = answers[q.id] === i
                return (
                  <label key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '11px 12px', fontSize: '15px', cursor: 'pointer', border: `2px solid ${on ? 'var(--brand)' : 'var(--border)'}`, borderRadius: 'var(--radius-sm)', background: on ? 'var(--brand-light)' : 'transparent' }}>
                    <input type="radio" name={q.id} checked={on} onChange={() => void pick(q.id, i)} style={{ marginTop: '3px' }} />
                    <span style={{ overflowWrap: 'anywhere' }}>{o}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginTop: '18px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>{answered} of {view.questions.length} answered</span>
        <button style={primaryBtn} disabled={submitting} onClick={() => {
          if (answered < view.questions.length && !confirm(`You have ${view.questions.length - answered} unanswered. Submit anyway?`)) return
          void finish()
        }}>{submitting ? 'Submitting…' : 'Submit quiz'}</button>
      </div>
    </div>
  )
}

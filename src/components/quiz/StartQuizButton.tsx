'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { startQuizAction } from '@/lib/quiz/actions'
import { errorBox, primaryBtn } from './ui'

export function StartQuizButton({ quizId, resume, minutes }: { quizId: string; resume: boolean; minutes: number }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div>
      {error && <div role="alert" style={{ ...errorBox, marginBottom: '8px' }}>{error}</div>}
      <button
        style={{ ...primaryBtn, background: 'var(--accent)', padding: '11px 24px', fontSize: '15px' }}
        disabled={pending}
        onClick={() => {
          if (!resume && !confirm(`Start now? The ${minutes}-minute timer begins immediately and you only get one attempt.`)) return
          setError(null)
          start(async () => {
            const r = await startQuizAction(quizId)
            if (!r.ok) { setError(r.error); router.refresh(); return }
            router.push(`/my-quizzes/${r.attemptId}`)
          })
        }}
      >{pending ? 'Starting…' : resume ? 'Continue quiz' : 'Take the quiz'}</button>
    </div>
  )
}

import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { QuizManagersPanel } from '@/components/quiz/QuizActions'
import { card, Pill, primaryBtn } from '@/components/quiz/ui'
import { getAuthUser } from '@/lib/auth/auth.service'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadQuizManagerPeople, loadQuizzes } from '@/lib/quiz/quiz.service'

const STATUS = {
  draft: { bg: 'var(--highlight-light)', color: 'var(--text-primary)', text: 'Draft' },
  published: { bg: '#E5F5EC', color: 'var(--status-green)', text: 'Published' },
  cancelled: { bg: 'var(--surface-1)', color: 'var(--text-muted)', text: 'Cancelled' },
} as const

export default async function QuizzesPage() {
  const user = await getAuthUser()
  const isAdmin = user?.role === 'super_admin' || user?.role === 'qa_manager'
  const [quizzes, people] = await Promise.all([loadQuizzes(), isAdmin ? loadQuizManagerPeople() : Promise.resolve([])])
  const now = Date.now()

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Daily Quizzes</h1>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: 0, maxWidth: '620px' }}>
            Timed quizzes for frontline agents. Build questions in the bank, pick a pool, set a live window and audience, then publish.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link href="/leaderboard" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Leaderboard</Link>
          <Link href="/quizzes/badges" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Badges</Link>
          <Link href="/quizzes/schedules" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Weekly schedule</Link>
          <Link href="/reports/quiz-trend" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Trend &amp; download</Link>
          <Link href="/quizzes/reports" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Weekly &amp; monthly report</Link>
          <Link href="/quizzes/sources" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Source library</Link>
          <Link href="/quizzes/bank" style={{ ...primaryBtn, background: 'var(--brand-light)', color: 'var(--brand)', textDecoration: 'none' }}>Question bank</Link>
          <Link href="/quizzes/new" style={{ ...primaryBtn, textDecoration: 'none' }}>+ New quiz</Link>
        </div>
      </div>

      {quizzes.length === 0 && <div style={{ ...card, textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>No quizzes yet. Add questions to the bank, then create the first quiz.</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {quizzes.map((q) => {
          const s = STATUS[q.status]
          const live = q.status === 'published' && now >= new Date(q.window_start).getTime() && now <= new Date(q.window_end).getTime()
          return (
            <Link key={q.id} href={`/quizzes/${q.id}`} prefetch={false} style={{ ...card, display: 'block', textDecoration: 'none', color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '15px', fontWeight: 600, overflowWrap: 'anywhere' }}>{q.title}</div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {live && <Pill bg="var(--accent)" color="white">Live now</Pill>}
                  <Pill bg={s.bg} color={s.color}>{s.text}</Pill>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '8px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                <span>{formatDhakaDateTime(q.window_start)} → {formatDhakaDateTime(q.window_end)}</span>
                <span>{q.question_count} questions · {Math.round(q.duration_seconds / 60)} min</span>
                <span>Pool {q.poolSize}</span>
                {q.summary && <span><b style={{ color: 'var(--text-secondary)' }}>{q.summary.completed}</b> of {q.summary.audience} done{q.summary.avgPercent !== null ? ` · avg ${q.summary.avgPercent}%` : ''}</span>}
              </div>
            </Link>
          )
        })}
      </div>

      {isAdmin && (
        <div style={{ ...card, marginTop: '28px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>Who can manage quizzes</h2>
          <QuizManagersPanel people={people} />
        </div>
      )}
    </div>
  )
}

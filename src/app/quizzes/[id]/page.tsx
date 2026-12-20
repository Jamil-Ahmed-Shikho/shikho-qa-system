import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { ExtendQuiz } from '@/components/quiz/ExtendQuiz'
import { QuizActions } from '@/components/quiz/QuizActions'
import { QuizForm } from '@/components/quiz/QuizForm'
import { card, Pill } from '@/components/quiz/ui'
import { formatDhakaDateTime } from '@/lib/dates/format'
import { loadAgentEmails, loadAttemptCount, loadQuestions, loadQuiz, loadTeamLeadOptions } from '@/lib/quiz/quiz.service'
import { isoToDhakaLocal, type QuizInput } from '@/lib/quiz/types'

export default async function QuizDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const loaded = await loadQuiz(id)
  if (!loaded) notFound()
  const { quiz, questionIds, audience } = loaded

  if (quiz.status === 'draft') {
    const [approved, teamLeads, agentEmails] = await Promise.all([loadQuestions('approved'), loadTeamLeadOptions(), loadAgentEmails(quiz.agent_ids)])
    const initial: QuizInput = {
      id: quiz.id, title: quiz.title, language: quiz.language, allTeams: quiz.all_teams, teamNames: quiz.team_names, siteNames: quiz.site_names,
      teamLeaderIds: quiz.team_leader_ids, agentRefs: agentEmails.join('\n'), includeOjt: quiz.include_ojt,
      windowStart: isoToDhakaLocal(quiz.window_start), windowEnd: isoToDhakaLocal(quiz.window_end),
      durationMinutes: Math.round(quiz.duration_seconds / 60), questionCount: quiz.question_count, questionIds,
    }
    return (
      <div>
        <BackLink href="/quizzes" label="Daily Quizzes" />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '14px' }}>
          <h1 style={{ fontSize: '22px', fontWeight: 600, margin: 0 }}>{quiz.title}</h1>
          <Pill bg="var(--highlight-light)" color="var(--text-primary)">Draft</Pill>
        </div>
        <div style={{ ...card, marginBottom: '18px' }}>
          <div style={{ fontSize: '14px', marginBottom: '10px' }}>
            Would reach <b>{audience}</b> agent{audience === 1 ? '' : 's'} · pool of <b>{questionIds.length}</b> question{questionIds.length === 1 ? '' : 's'}.
          </div>
          <QuizActions id={quiz.id} status="draft" />
        </div>
        <QuizForm initial={initial} approved={approved} teamLeads={teamLeads} />
      </div>
    )
  }

  const pool = (await loadQuestions()).filter((q) => questionIds.includes(q.id))
  const attempted = await loadAttemptCount(quiz.id)
  const now = Date.now()
  const closed = new Date(quiz.window_end).getTime() <= now
  const canExtend = quiz.status === 'published' && new Date(quiz.window_start).getTime() > now - 7 * 86_400_000
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '14px' }}>
        <h1 style={{ fontSize: '22px', fontWeight: 600, margin: 0 }}>{quiz.title}</h1>
        <Pill bg={quiz.status === 'published' ? '#E5F5EC' : 'var(--surface-1)'} color={quiz.status === 'published' ? 'var(--status-green)' : 'var(--text-muted)'}>{quiz.status === 'published' ? 'Published' : 'Cancelled'}</Pill>
      </div>
      <div style={{ ...card, marginBottom: '18px', fontSize: '14px', lineHeight: 1.7 }}>
        <div><b>Window:</b> {formatDhakaDateTime(quiz.window_start)} → {formatDhakaDateTime(quiz.window_end)}</div>
        <div><b>Each agent:</b> {quiz.question_count} questions in {Math.round(quiz.duration_seconds / 60)} min · {quiz.language === 'bn' ? 'বাংলা' : 'English'}</div>
        <div><b>Audience:</b> {audience} agent{audience === 1 ? '' : 's'}{quiz.agent_ids.length > 0 ? ' (specific agents)' : quiz.all_teams ? ' (all teams)' : ` (${quiz.team_names.join(', ')})`}{quiz.site_names.length ? ` · ${quiz.site_names.join(', ')}` : ''}{quiz.include_ojt ? ' · incl. OJT' : ''}</div>
        <div><b>Pool:</b> {pool.length} questions</div>
        <div style={{ marginTop: '12px' }}><QuizActions id={quiz.id} status={quiz.status} /></div>
        {quiz.status === 'published' && <div style={{ marginTop: '10px' }}><Link href={`/quizzes/${quiz.id}/report`} style={{ fontSize: '14px', fontWeight: 600, color: 'var(--brand)' }}>Report for this day (all its quizzes) →</Link></div>}
      </div>
      {canExtend && <ExtendQuiz id={quiz.id} closed={closed} waiting={attempted === null ? null : Math.max(0, audience - attempted)} />}
      <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 8px' }}>Pool</h2>
      <ol style={{ paddingLeft: '20px', fontSize: '14px', color: 'var(--text-secondary)' }}>
        {pool.map((q) => <li key={q.id} style={{ marginBottom: '4px' }}>{q.question_text}</li>)}
      </ol>
    </div>
  )
}

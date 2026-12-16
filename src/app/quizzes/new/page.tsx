import { BackLink } from '@/components/common/BackLink'
import { QuizForm } from '@/components/quiz/QuizForm'
import { loadQuestions, loadTeamLeadOptions } from '@/lib/quiz/quiz.service'
import type { QuizInput } from '@/lib/quiz/types'

export default async function NewQuizPage() {
  const [approved, teamLeads] = await Promise.all([loadQuestions('approved'), loadTeamLeadOptions()])
  const initial: QuizInput = {
    title: '', language: 'en', allTeams: true, teamNames: [], siteNames: [], teamLeaderIds: [], agentRefs: '', includeOjt: false,
    windowStart: '', windowEnd: '', durationMinutes: 5, questionCount: 10, questionIds: [],
  }
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 16px' }}>New quiz</h1>
      <QuizForm initial={initial} approved={approved} teamLeads={teamLeads} />
    </div>
  )
}

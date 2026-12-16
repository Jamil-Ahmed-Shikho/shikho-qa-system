import { BackLink } from '@/components/common/BackLink'
import { QuestionBank } from '@/components/quiz/QuestionBank'
import { loadQuestions } from '@/lib/quiz/quiz.service'

export default async function QuestionBankPage() {
  const questions = await loadQuestions()
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Question bank</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 18px', maxWidth: '640px' }}>
        Only <b>approved</b> questions can go into a quiz. A question already used in a published quiz is frozen — archive it and add a corrected copy instead.
      </p>
      <QuestionBank questions={questions} />
    </div>
  )
}

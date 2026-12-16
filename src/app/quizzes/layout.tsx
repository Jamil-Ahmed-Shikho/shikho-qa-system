import { redirect } from 'next/navigation'
import { AppShell } from '@/components/layout/AppShell'
import { canManageQuizzes } from '@/lib/quiz/quiz.service'

// Daily Quiz management. Super Admin / Deputy Manager always; anyone else only with the
// per-user "can manage quizzes" switch (users.can_manage_quizzes) — checked here and, for real, by RLS.
export default async function QuizzesLayout({ children }: { children: React.ReactNode }) {
  if (!(await canManageQuizzes())) redirect('/dashboard')
  return (
    <AppShell>
      <div style={{ maxWidth: '960px', margin: '0 auto' }}>{children}</div>
    </AppShell>
  )
}

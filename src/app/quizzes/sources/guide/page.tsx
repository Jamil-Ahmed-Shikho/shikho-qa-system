import { BackLink } from '@/components/common/BackLink'
import { GuideEditor } from '@/components/quiz/GuideEditor'
import { card } from '@/components/quiz/ui'
import { loadQuestionGuide } from '@/lib/quiz/sources.service'
import { formatDhakaDateTime } from '@/lib/dates/format'

export const dynamic = 'force-dynamic'

export default async function QuestionGuidePage() {
  let guide: Awaited<ReturnType<typeof loadQuestionGuide>> | null = null
  try { guide = await loadQuestionGuide() } catch (e) { console.error(e) }
  return (
    <div style={{ maxWidth: '820px' }}>
      <BackLink href="/quizzes/sources" label="Source library" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Question writing guide</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 16px' }}>
        Your own rules for how AI should write questions. They are added to every new set, from Gemini and from the copied prompt. Questions already made don&apos;t change.
      </p>
      {guide === null
        ? <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>The guide could not be loaded. Please reload the page.</div>
        : <GuideEditor key={guide.savedAt ?? 'new'} body={guide.body} savedAt={guide.savedAt ? formatDhakaDateTime(guide.savedAt) : null} />}
    </div>
  )
}

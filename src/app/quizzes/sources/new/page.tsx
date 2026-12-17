import { BackLink } from '@/components/common/BackLink'
import { NewSourceForms } from '@/components/quiz/SourceForms'

export default function NewSourcePage() {
  return (
    <div style={{ maxWidth: '720px' }}>
      <BackLink href="/quizzes/sources" label="Source library" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 16px' }}>New source</h1>
      <NewSourceForms />
    </div>
  )
}

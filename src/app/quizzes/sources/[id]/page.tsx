import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { SourceEditor } from '@/components/quiz/SourceEditor'
import { card, Pill } from '@/components/quiz/ui'
import { geminiConfigured } from '@/lib/quiz/gemini'
import { loadQuestionGuide, loadSource, loadSourceQuestions } from '@/lib/quiz/sources.service'

// Generating up to 50 questions with AI can take a minute; the generate action runs under this page's limit.
export const maxDuration = 120

export const dynamic = 'force-dynamic'

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const source = await loadSource(id)
  if (!source) notFound()
  const questions = await loadSourceQuestions(id)
  const guide = await loadQuestionGuide().catch(() => ({ body: '' }))
  const label = source.status === 'draft' ? 'Needs review' : source.status === 'active' ? 'Active' : source.archived_reason === 'expired' ? 'Expired' : 'Archived'
  return (
    <div style={{ maxWidth: '820px' }}>
      <BackLink href="/quizzes/sources" label="Source library" />
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', margin: '0 0 16px' }}>
        <h1 style={{ fontSize: '22px', fontWeight: 600, margin: 0, overflowWrap: 'anywhere' }}>{source.title}</h1>
        <Pill bg="var(--brand-light)" color="var(--brand)">{label}</Pill>
      </div>
      <SourceEditor key={source.status + source.body_text.length} source={source} aiReady={geminiConfigured()} extras={{ title: source.title, guide: guide.body, asked: questions.map((q) => q.question_text) }} />
      <div style={{ ...card, marginTop: '16px' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 8px' }}>Questions made from this source ({questions.length})</h2>
        {questions.length === 0 && <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: 0 }}>None yet.</p>}
        {questions.map((q) => (
          <div key={q.id} style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid var(--border)', fontSize: '13.5px' }}>
            <span style={{ overflowWrap: 'anywhere' }}>{q.question_text}</span><Pill bg="var(--surface-1)" color="var(--text-secondary)">{q.status}</Pill>
          </div>
        ))}
        {questions.length > 0 && <p style={{ margin: '10px 0 0' }}><Link href="/quizzes/bank" style={{ fontSize: '14px', color: 'var(--brand)', fontWeight: 600 }}>Open the question bank →</Link></p>}
      </div>
    </div>
  )
}

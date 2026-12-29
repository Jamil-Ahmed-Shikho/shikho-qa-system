import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { card, ghostBtn, Pill, primaryBtn } from '@/components/quiz/ui'
import { loadSources } from '@/lib/quiz/sources.service'

export const dynamic = 'force-dynamic'

const STATUS = {
  draft: { bg: 'var(--highlight-light)', color: 'var(--text-primary)', text: 'Needs review' },
  active: { bg: '#E5F5EC', color: 'var(--status-green)', text: 'Active' },
  archived: { bg: 'var(--surface-1)', color: 'var(--text-muted)', text: 'Archived' },
} as const
const KIND = { pdf: 'PDF', text: 'Text', mistakes: 'Mistakes' } as const

export default async function SourcesPage() {
  let sources: Awaited<ReturnType<typeof loadSources>> | null = null
  try { sources = await loadSources() } catch (e) { console.error(e) }
  return (
    <div>
      <BackLink href="/quizzes" label="Daily Quizzes" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '18px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Source library</h1>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: 0, maxWidth: '600px' }}>PDFs, scripts, notices and top mistakes that questions are made from. Review the text, set a valid-until date, then generate questions.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link href="/quizzes/sources/guide" style={{ ...ghostBtn, textDecoration: 'none' }}>Question writing guide</Link>
          <Link href="/quizzes/sources/new" style={{ ...primaryBtn, textDecoration: 'none' }}>+ New source</Link>
        </div>
      </div>
      {sources === null && <div role="alert" style={{ ...card, color: 'var(--alert)', fontSize: '14px' }}>The library could not be loaded. If this is the first time, the database update for Phase 3 may not be applied yet.</div>}
      {sources?.length === 0 && <div style={{ ...card, textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>No sources yet.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {sources?.map((s) => {
          const st = STATUS[s.status]
          return (
            <Link key={s.id} href={`/quizzes/sources/${s.id}`} prefetch={false} style={{ ...card, display: 'block', textDecoration: 'none', color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '15px', fontWeight: 600, overflowWrap: 'anywhere' }}>{s.title}</div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <Pill bg="var(--brand-light)" color="var(--brand)">{KIND[s.kind]}</Pill>
                  <Pill bg={st.bg} color={st.color}>{s.status === 'archived' && s.archived_reason === 'expired' ? 'Expired' : st.text}</Pill>
                </div>
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '6px' }}>
                {s.questionCount} question{s.questionCount === 1 ? '' : 's'}{s.topic ? ` · ${s.topic}` : ''}{s.tags.length ? ` · ${s.tags.join(', ')}` : ''}{s.valid_until ? ` · valid until ${s.valid_until}` : ''}
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}

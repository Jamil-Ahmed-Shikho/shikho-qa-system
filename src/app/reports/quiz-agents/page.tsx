import { BackLink } from '@/components/common/BackLink'
import { AgentQuizTable, HardQuestions } from '@/components/quiz/AgentQuizTables'
import { ReportBanner } from '@/components/quiz/report-ui'
import { card } from '@/components/quiz/ui'
import { agentQuizRows, hardestQuestions } from '@/lib/quiz/agents'
import { loadTrendRows, loadWrongAnswers, twoWeekRange } from '@/lib/quiz/trend.service'

export const dynamic = 'force-dynamic'

const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 10px' } as const

export default async function QuizAgentsPage({ searchParams }: { searchParams: Promise<{ tl?: string }> }) {
  const { tl } = await searchParams
  const range = twoWeekRange()
  const [rows, wrong] = await Promise.all([loadTrendRows(range.from, range.to), loadWrongAnswers(range.from, range.to, { tlId: tl && tl !== 'none' ? tl : undefined })])
  const all = agentQuizRows(rows ?? [], wrong, range.thisWeekStart)
  const tls = [...new Map(all.map((r) => [r.tlKey, r.tl])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const shown = tl ? all.filter((r) => r.tlKey === tl) : all
  const shownIds = new Set(shown.map((r) => r.agentId))

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <ReportBanner title="Quiz performance by agent" subtitle="Last sales week and this week · closed quizzes only · a missed quiz counts as 0" />
      {rows === null ? <div style={card}>You don&apos;t have access to this report.</div> : (
        <>
          {tls.length > 1 && (
            <form key={tl ?? ''} method="get" style={{ ...card, display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '16px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Team Lead
                <select name="tl" defaultValue={tl ?? ''} style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--paper)', color: 'var(--text-primary)', fontSize: '13.5px' }}>
                  <option value="">All</option>{tls.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <button type="submit" style={{ padding: '8px 16px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, border: 'none', background: 'var(--brand)', color: '#fff', cursor: 'pointer' }}>Show</button>
            </form>
          )}
          <div style={{ ...card, marginBottom: '16px' }}>
            <h2 style={h2}>{shown.length} agent{shown.length === 1 ? '' : 's'}, lowest score first</h2>
            <AgentQuizTable rows={shown} showTl={tls.length > 1} />
          </div>
          <div style={{ ...card, marginBottom: '16px' }}>
            <h2 style={h2}>Questions answered wrong most</h2>
            <HardQuestions items={hardestQuestions(wrong.filter((w) => shownIds.has(w.agent_id)), 10)} />
          </div>
        </>
      )}
    </div>
  )
}

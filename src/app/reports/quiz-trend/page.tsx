import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { KpiRow, ReportBanner } from '@/components/quiz/report-ui'
import { TrendChart } from '@/components/quiz/TrendChart'
import { card } from '@/components/quiz/ui'
import {
  METRIC_LABEL, RANGE_PRESETS, agentDays, byDay, change, direction, filterRows, groupTrends, trendRange,
  type GroupBy, type Metric, type TrendParams,
} from '@/lib/quiz/trend'
import { loadTrendRows } from '@/lib/quiz/trend.service'

export const dynamic = 'force-dynamic'

const cell = { padding: '8px 10px', fontSize: '13.5px', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap', textAlign: 'right' } as const
const head = { ...cell, borderTop: 'none', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' } as const
const first = { textAlign: 'left', position: 'sticky', left: 0, background: 'var(--paper)' } as const
const field = { padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--paper)', color: 'var(--text-primary)', fontSize: '13.5px' } as const
const fieldLabel = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' } as const
const button = { padding: '8px 16px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 600, border: 'none', background: 'var(--brand)', color: '#fff', cursor: 'pointer', textDecoration: 'none' } as const
const h2 = { fontSize: '16px', fontWeight: 600, margin: '0 0 10px' } as const

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const percent = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v)}%`)

function Delta({ value }: { value: number | null }) {
  const dir = direction(value)
  if (dir === null) return <span style={{ color: 'var(--text-muted)' }}>—</span>
  const look = { up: ['▲ Up', 'var(--status-green)'], down: ['▼ Down', 'var(--alert)'], flat: ['● Steady', 'var(--text-muted)'] }[dir]
  return <span style={{ color: look[1], fontWeight: 700 }}>{look[0]} {value! > 0 ? '+' : ''}{Math.round(value!)}</span>
}

export default async function QuizTrendPage({ searchParams }: { searchParams: Promise<TrendParams> }) {
  const sp = await searchParams
  const range = trendRange(sp)
  const rows = await loadTrendRows(range.from, range.to)
  const by: GroupBy = sp.by === 'channel' ? 'channel' : 'tl'
  const metric: Metric = sp.metric === 'attended' || sp.metric === 'attendance' ? sp.metric : 'all'

  const query = (over: Partial<TrendParams>) => {
    const merged: TrendParams = { ...sp, ...over }
    return new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]).toString()
  }

  const all = rows ?? []
  const filtered = filterRows(all, sp)
  const list = agentDays(filtered)
  const stats = byDay(list)
  const days = [...stats.keys()]
  const filteredView = !!(sp.channel || sp.tl)
  const wholeStats = filteredView ? byDay(agentDays(all)) : null
  const groups = groupTrends(list, by, metric, days)
  const channels = [...new Set(all.map((r) => r.channel))].sort()
  const tls = [...new Map(all.filter((r) => !sp.channel || r.channel === sp.channel).map((r) => [r.tl_id ?? 'none', r.tl])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
  const series = (pick: Metric) => days.map((d) => stats.get(d)![pick])

  return (
    <div className="quiz-trend">
      <style>{`
        .quiz-trend { --trend-score: #304090; --trend-attendance: #C02080; }
        @media (prefers-color-scheme: dark) { .quiz-trend { --trend-score: #8C9CF0; --trend-attendance: #E667B0; } }
      `}</style>
      <BackLink href="/dashboard" label="Dashboard" />
      <p style={{ margin: '0 0 12px' }}><Link href="/reports/quiz-agents" style={{ color: 'var(--brand)', fontWeight: 600, fontSize: '13.5px' }}>Agent-wise scores and wrong answers →</Link></p>
      <ReportBanner title="Quiz trend" subtitle={`${dayLabel(range.from)} to ${dayLabel(range.to)} · closed quizzes only`} />

      {rows === null ? <div style={card}>You don&apos;t have access to this report.</div> : (
        <>
          <div style={{ ...card, marginBottom: '16px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
              {RANGE_PRESETS.map((n) => (
                <Link key={n} href={`/reports/quiz-trend?${query({ days: String(n), from: undefined, to: undefined })}`}
                  style={{ ...button, border: '1px solid var(--border)', background: range.preset === n ? 'var(--brand)' : 'var(--paper)', color: range.preset === n ? '#fff' : 'var(--text-secondary)' }}>
                  Last {n} days
                </Link>
              ))}
            </div>
            <form key={query({})} method="get" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={fieldLabel}>From<input type="date" name="from" defaultValue={range.from} style={field} /></label>
              <label style={fieldLabel}>To<input type="date" name="to" defaultValue={range.to} style={field} /></label>
              <label style={fieldLabel}>Team / site<select name="channel" defaultValue={sp.channel ?? ''} style={field}>
                <option value="">All</option>{channels.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></label>
              <label style={fieldLabel}>Team Lead<select name="tl" defaultValue={sp.tl ?? ''} style={field}>
                <option value="">All</option>{tls.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
              <label style={fieldLabel}>Compare by<select name="by" defaultValue={by} style={field}>
                <option value="tl">Team Lead</option><option value="channel">Team / site</option>
              </select></label>
              <label style={fieldLabel}>Table shows<select name="metric" defaultValue={metric} style={field}>
                {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
              </select></label>
              <button type="submit" style={button}>Show</button>
              {/* A plain link: a download must not go through the router. */}
              <a href={`/reports/quiz-trend/download?${query({})}`} style={{ ...button, background: 'var(--brand-light)', color: 'var(--text-primary)' }}>
                <i className="ti ti-download" aria-hidden /> Download raw data (CSV)
              </a>
            </form>
          </div>

          {days.length === 0 ? <div style={card}>No closed quizzes for this choice.</div> : (
            <>
              <KpiRow items={(['all', 'attended', 'attendance'] as Metric[]).map((m) => {
                const delta = change(series(m))
                const dir = direction(delta)
                const known = series(m).filter((v): v is number => v !== null)
                return {
                  label: METRIC_LABEL[m],
                  value: percent(known.length ? known.reduce((a, b) => a + b, 0) / known.length : null),
                  color: m === 'attendance' ? 'var(--accent)' : 'var(--brand)',
                  sub: dir === null ? 'Needs 2 days to show a trend' : `${dir === 'up' ? '▲ Improving' : dir === 'down' ? '▼ Falling' : '● Steady'} ${delta! > 0 ? '+' : ''}${Math.round(delta!)} points`,
                }
              })} />

              <div style={{ ...card, marginBottom: '16px' }}>
                <h2 style={h2}>Day by day</h2>
                <TrendChart days={days} series={[
                  { label: METRIC_LABEL.all, color: 'var(--trend-score)', values: series('all') },
                  { label: 'Attendance', color: 'var(--trend-attendance)', values: series('attendance') },
                  ...(wholeStats ? [{ label: 'Score, everyone you can see', color: 'var(--text-muted)', dashed: true, values: days.map((d) => wholeStats.get(d)?.all ?? null) }] : []),
                ]} />
                <div style={{ overflowX: 'auto', marginTop: '12px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={{ ...head, ...first }}>Date</th><th style={head}>Attended</th><th style={head}>Attendance</th><th style={head}>Score of attended</th><th style={head}>Score (missed = 0)</th></tr></thead>
                    <tbody>{[...days].reverse().map((d) => {
                      const s = stats.get(d)!
                      return <tr key={d}><td style={{ ...cell, ...first }}>{dayLabel(d)}</td><td style={cell}>{s.attendedCount} of {s.people}</td><td style={cell}>{percent(s.attendance)}</td><td style={cell}>{percent(s.attended)}</td><td style={cell}>{percent(s.all)}</td></tr>
                    })}</tbody>
                  </table>
                </div>
              </div>

              <div style={{ ...card, marginBottom: '16px' }}>
                <h2 style={{ ...h2, marginBottom: '4px' }}>By {by === 'tl' ? 'Team Lead' : 'team / site'} — {METRIC_LABEL[metric]}</h2>
                <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '0 0 10px' }}>
                  Change compares the later half of the days with the earlier half. A difference of 2 points or less counts as steady. Quizzes differ in difficulty, so compare a team with the others on the same day too.
                </p>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={{ ...head, ...first }}>{by === 'tl' ? 'Team Lead' : 'Team / site'}</th><th style={head}>Agents</th><th style={{ ...head, textAlign: 'left' }}>Change</th>
                      {days.map((d) => <th key={d} style={head}>{dayLabel(d)}</th>)}
                    </tr></thead>
                    <tbody>{groups.map((g) => (
                      <tr key={g.key}>
                        <td style={{ ...cell, ...first }}>
                          <Link href={`/reports/quiz-trend?${query(by === 'tl' ? { tl: g.key } : { channel: g.key, tl: undefined })}`} style={{ color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>{g.label}</Link>
                        </td>
                        <td style={cell}>{g.people}</td>
                        <td style={{ ...cell, textAlign: 'left' }}><Delta value={g.delta} /></td>
                        {days.map((d) => <td key={d} style={cell}>{percent(g.days.get(d)?.[metric])}</td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

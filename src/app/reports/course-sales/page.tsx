import Link from 'next/link'
import { BackLink } from '@/components/common/BackLink'
import { getAuthUser } from '@/lib/auth/auth.service'
import { describeRange } from '@/lib/dates/sales-week'
import { formatUsd } from '@/lib/money/usd'
import { selectStyle } from '@/components/reports/CampaignReportView'
import {
  aggregateBy, buildCourseMatrix, COURSE_PERIOD_OPTIONS, coursePeriodRange, distinctAgents, distinctSites,
  distinctTeamLeaders, distinctTeams, filterRows, isMissingCourseSalesSchema, loadCourseSalesRows, parseCoursePeriod, totalsOf,
  type BreakdownRow, type CourseMatrix, type CourseSalesRow,
} from '@/lib/revenue/course-sales.service'

type SP = Record<string, string | undefined>

const th: React.CSSProperties = {
  textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase',
  letterSpacing: '0.04em', padding: '8px 10px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap',
}
const td: React.CSSProperties = { fontSize: '13px', padding: '9px 10px', borderBottom: '1px solid var(--border)' }
const card: React.CSSProperties = {
  background: 'var(--paper)', borderStyle: 'solid', borderWidth: '1px', borderColor: 'var(--border)',
  borderRadius: 'var(--radius-md)', padding: '18px 20px', marginBottom: '20px',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
      {label}
      {children}
    </label>
  )
}

function BreakdownTable({ title, rows, labelHeader }: { title: string; rows: BreakdownRow[]; labelHeader: string }) {
  return (
    <section style={card} aria-label={title}>
      <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 10px' }}>{title}</h2>
      {rows.length === 0 ? (
        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No sales in this period / filter.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '460px' }}>
            <thead>
              <tr>
                <th style={th}>{labelHeader}</th>
                <th style={th}>Sales</th>
                <th style={th}>% of sales</th>
                <th style={th}>Revenue</th>
                <th style={th}>% of revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td style={td}><b>{r.key}</b></td>
                  <td style={td}>{r.saleCount}</td>
                  <td style={td}>{r.pctOfCount === null ? '—' : `${r.pctOfCount}%`}</td>
                  <td style={td}>{formatUsd(r.revenueUsd)}</td>
                  <td style={td}>{r.pctOfRevenue === null ? '—' : `${r.pctOfRevenue}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** Course x purchase-type cross-tab — Jamil's own ask: "course wise how many full sale, how many installment... and a total", not just two separate flat tables. Each cell: the count, and (in small muted text) what share of THAT COURSE's own sales it is — so the mix within a course is readable at a glance, not just the overall split. A bottom Total row sums every column, answering "and a total" across courses too. */
function CourseMatrixTable({ matrix }: { matrix: CourseMatrix }) {
  const cellTd: React.CSSProperties = { ...td, textAlign: 'right' }
  return (
    <section style={card} aria-label="By course and purchase type">
      <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 10px' }}>By course and purchase type</h2>
      {matrix.rows.length === 0 ? (
        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No sales in this period / filter.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: `${420 + matrix.types.length * 100}px` }}>
            <thead>
              <tr>
                <th style={th}>Course</th>
                {matrix.types.map((t) => <th key={t} style={{ ...th, textAlign: 'right' }}>{t}</th>)}
                <th style={{ ...th, textAlign: 'right' }}>Total sales</th>
                <th style={{ ...th, textAlign: 'right' }}>% of sales</th>
                <th style={{ ...th, textAlign: 'right' }}>Revenue</th>
                <th style={{ ...th, textAlign: 'right' }}>% of revenue</th>
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((r) => (
                <tr key={r.course}>
                  <td style={td}><b>{r.course}</b></td>
                  {matrix.types.map((t) => {
                    const n = r.counts[t] ?? 0
                    const pct = r.totalCount > 0 && n > 0 ? Math.round((n / r.totalCount) * 1000) / 10 : null
                    return (
                      <td key={t} style={cellTd}>
                        {n === 0 ? <span style={{ color: 'var(--text-muted)' }}>—</span> : (
                          <>
                            {n}
                            {pct !== null && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{pct}%</div>}
                          </>
                        )}
                      </td>
                    )
                  })}
                  <td style={{ ...cellTd, fontWeight: 600 }}>{r.totalCount}</td>
                  <td style={cellTd}>{r.pctOfCount === null ? '—' : `${r.pctOfCount}%`}</td>
                  <td style={cellTd}>{formatUsd(r.totalRevenue)}</td>
                  <td style={cellTd}>{r.pctOfRevenue === null ? '—' : `${r.pctOfRevenue}%`}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ ...td, fontWeight: 700, borderBottom: 'none' }}>Total</td>
                {matrix.types.map((t) => (
                  <td key={t} style={{ ...cellTd, fontWeight: 700, borderBottom: 'none' }}>{matrix.totals.counts[t] ?? 0}</td>
                ))}
                <td style={{ ...cellTd, fontWeight: 700, borderBottom: 'none' }}>{matrix.totals.totalCount}</td>
                <td style={{ ...cellTd, borderBottom: 'none' }}>100%</td>
                <td style={{ ...cellTd, fontWeight: 700, borderBottom: 'none' }}>{formatUsd(matrix.totals.totalRevenue)}</td>
                <td style={{ ...cellTd, borderBottom: 'none' }}>100%</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  )
}

export default async function CourseSalesReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const user = await getAuthUser()
  const isAuditor = user?.role === 'qa_auditor'
  const view = sp.view === 'mine' || sp.view === 'team' ? sp.view : isAuditor ? 'mine' : 'team'

  const period = parseCoursePeriod(sp.period)
  const range = coursePeriodRange(period)

  let allRows: CourseSalesRow[] = []
  let failure: unknown = null
  try {
    allRows = await loadCourseSalesRows(range.from, range.to, view)
  } catch (err) {
    failure = err
    if (!isMissingCourseSalesSchema(err)) console.error(err)
  }

  const teamOptions = distinctTeams(allRows)
  const siteOptions = distinctSites(allRows)
  // Narrowed by Team/Site (but not by Team Leader/Agent themselves, which would be
  // circular) so picking a team shrinks these lists to match, instead of always
  // showing everyone in scope.
  const teamSiteOnly = filterRows(allRows, { team: sp.team || null, site: sp.site || null, teamLeaderId: null, agentId: null })
  const teamLeaderOptions = distinctTeamLeaders(teamSiteOnly)
  const agentOptions = distinctAgents(filterRows(teamSiteOnly, { team: null, site: null, teamLeaderId: sp.teamLeader || null, agentId: null }))

  const filters = { team: sp.team || null, site: sp.site || null, teamLeaderId: sp.teamLeader || null, agentId: sp.agent || null }
  const rows = filterRows(allRows, filters)
  const totals = totalsOf(rows)
  const courseMatrix = buildCourseMatrix(rows)
  const byPurchaseType = aggregateBy(rows, (r) => r.purchaseType)

  const qs = (overrides: Record<string, string | undefined>) => {
    const p = new URLSearchParams()
    const merged = { period: sp.period, view: sp.view, team: sp.team, site: sp.site, teamLeader: sp.teamLeader, agent: sp.agent, ...overrides }
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v)
    return `/reports/course-sales?${p.toString()}`
  }

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Course-wise Sales Report</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 20px', maxWidth: '700px' }}>
        Which courses are selling, by purchase type (full / installment / quarter / remaining), and by team.
        Updated once a day from the CRM, same as every other revenue figure in this system.
      </p>

      <form
        method="get"
        style={{
          display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end',
          background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '16px', marginBottom: '20px',
        }}
      >
        <Field label="Period">
          <select name="period" defaultValue={period} style={selectStyle}>
            {COURSE_PERIOD_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </Field>
        {isAuditor && (
          <Field label="View">
            <select name="view" defaultValue={view} style={selectStyle}>
              <option value="mine">My agents</option>
              <option value="team">Everyone</option>
            </select>
          </Field>
        )}
        <Field label="Team">
          <select name="team" defaultValue={sp.team ?? ''} style={selectStyle}>
            <option value="">All teams</option>
            {teamOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Site">
          <select name="site" defaultValue={sp.site ?? ''} style={selectStyle}>
            <option value="">All sites</option>
            {siteOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Team Leader">
          <select name="teamLeader" defaultValue={sp.teamLeader ?? ''} style={selectStyle}>
            <option value="">All Team Leaders</option>
            {teamLeaderOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Agent">
          <select name="agent" defaultValue={sp.agent ?? ''} style={selectStyle}>
            <option value="">All agents</option>
            {agentOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <button type="submit" style={{
          padding: '9px 18px', fontSize: '13px', fontWeight: 600, color: 'white', background: 'var(--brand)',
          border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
        }}>
          Apply filters
        </button>
        {(sp.team || sp.site || sp.teamLeader || sp.agent) && (
          <Link href={qs({ team: undefined, site: undefined, teamLeader: undefined, agent: undefined })} style={{ fontSize: '12px', color: 'var(--text-muted)', textDecoration: 'none', padding: '9px 4px' }}>
            Clear filters
          </Link>
        )}
      </form>

      {failure ? (
        isMissingCourseSalesSchema(failure) ? (
          <div role="alert" style={{ padding: '16px 20px', borderRadius: 'var(--radius-md)', background: 'var(--highlight-light)', border: '1px solid var(--highlight)', fontSize: '14px' }}>
            <b>This database change hasn&apos;t been applied yet.</b> Run <code>supabase/schema_124_revenue_purchase_type.sql</code> and <code>supabase/schema_125_course_sales_report.sql</code>, then reload.
          </div>
        ) : (
          <div role="alert" style={{ color: 'var(--alert)', fontSize: '14px' }}>Could not be loaded right now. Try again shortly.</div>
        )
      ) : (
        <>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 14px' }}>
            {describeRange(range)} · <b>{totals.saleCount}</b> sale{totals.saleCount === 1 ? '' : 's'} · <b>{formatUsd(totals.revenueUsd)}</b> total revenue
          </div>
          <CourseMatrixTable matrix={courseMatrix} />
          <BreakdownTable title="By purchase type (overall)" rows={byPurchaseType} labelHeader="Type" />
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '-8px 0 0' }}>
            &ldquo;Not captured&rdquo; rows are sales synced before this report was built, or where the CRM sent no value — this fills in as new sales come in daily, and the historical backfill (separate step) catches up older ones.
          </p>
        </>
      )}
    </div>
  )
}

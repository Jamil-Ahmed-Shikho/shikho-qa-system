import type { AuditComparison } from '@/lib/audits/compare.service'
import { formatDhakaDateTime } from '@/lib/dates/format'
import Link from 'next/link'

const card: React.CSSProperties = {
  background: 'var(--paper)', borderStyle: 'solid', borderWidth: '1px', borderColor: 'var(--border)',
  borderRadius: 'var(--radius-md)', padding: '16px 18px', marginBottom: '20px',
}
const th: React.CSSProperties = { textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '8px', fontWeight: 600 }
const td: React.CSSProperties = { padding: '8px', fontSize: '13px', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'var(--border)', verticalAlign: 'top' }

function Pill({ ok, label }: { ok: boolean; label: string }) {
  const color = ok ? 'var(--status-green)' : 'var(--alert)'
  return <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 9px', borderRadius: 'var(--radius-pill)', borderStyle: 'solid', borderWidth: '1px', borderColor: color, color }}>{label}</span>
}

function SideHeader({ label, side }: { label: string; side: AuditComparison['original'] }) {
  return (
    <div style={{ flex: 1, minWidth: '220px' }}>
      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' }}>{label}</div>
      <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>
        {side.scorePercent === null ? '—' : `${side.scorePercent}%`}
      </div>
      <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
        {side.criticalFail && <Pill ok={false} label="Critical fatal" />}
        {side.passed !== null && <Pill ok={side.passed} label={side.passed ? 'Passed' : 'Did not pass'} />}
        {side.status === 'draft' && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>(not yet submitted)</span>}
      </div>
      <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '8px' }}>
        {side.auditorName ?? '—'}
        {side.submittedAt && <div style={{ color: 'var(--text-muted)' }}>{formatDhakaDateTime(side.submittedAt)}</div>}
      </div>
      <Link href={`/audits/${side.id}`} style={{ fontSize: '12px', color: 'var(--brand)', textDecoration: 'underline' }}>Open this audit →</Link>
    </div>
  )
}

/**
 * Side-by-side comparison of an audit against its re-audit — the Deputy Manager's own calibration
 * re-audit of a Sales Coach's call, or a Review Request's re-audit. Every parameter and fatal error
 * is shown once, both sides' outcomes next to it, with a disagreement highlighted (left border +
 * tinted background) so the reader doesn't have to scan 16 rows to spot the 2 that actually differ.
 */
export function ReauditComparisonView({ comparison, leftLabel, rightLabel }: {
  comparison: AuditComparison
  /** e.g. "Sales Coach" / "Deputy Manager", or "Original" / "Revised re-audit" for a Review Request. */
  leftLabel: string
  rightLabel: string
}) {
  const { parameters, fatals } = comparison
  const diffCount = parameters.filter((p) => p.differs).length + fatals.filter((f) => f.differs).length

  return (
    <div>
      <div style={card}>
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
          <b>{comparison.agentName}</b> · {comparison.rubricName}
        </div>
        <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
          <SideHeader label={leftLabel} side={comparison.original} />
          <SideHeader label={rightLabel} side={comparison.reaudit} />
        </div>
        <div style={{ marginTop: '14px', fontSize: '13px', fontWeight: 600, color: diffCount > 0 ? 'var(--alert)' : 'var(--status-green)' }}>
          {diffCount === 0 ? 'No disagreement — every parameter and fatal matched.' : `${diffCount} ${diffCount === 1 ? 'row disagrees' : 'rows disagree'} between the two — highlighted below.`}
        </div>
      </div>

      <div style={card}>
        <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>Parameters</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={th}>Parameter</th>
                <th style={th}>{leftLabel}</th>
                <th style={th}>{rightLabel}</th>
              </tr>
            </thead>
            <tbody>
              {parameters.map((p) => (
                <ParameterRow key={p.parameterId} p={p} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {fatals.length > 0 && (
        <div style={card}>
          <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>Fatal errors</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>Fatal</th>
                  <th style={th}>{leftLabel}</th>
                  <th style={th}>{rightLabel}</th>
                </tr>
              </thead>
              <tbody>
                {fatals.map((f) => (
                  <FatalRow key={f.fatalId} f={f} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function ParameterRow({ p }: { p: import('@/lib/audits/compare.service').ComparisonParameterRow }) {
  const rowStyle: React.CSSProperties = p.differs
    ? { background: 'color-mix(in srgb, var(--alert) 7%, transparent)', borderLeft: '3px solid var(--alert)' }
    : {}
  return (
    <tr style={rowStyle}>
      <td style={td}>
        <div style={{ fontWeight: 600 }}>{p.parameterName}</div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{p.categoryName} · {p.points} pts</div>
      </td>
      <OutcomeCell result={p.original} />
      <OutcomeCell result={p.reaudit} />
    </tr>
  )
}

function OutcomeCell({ result }: { result: { passed: boolean; feedback: string | null } | null }) {
  if (!result) return <td style={{ ...td, color: 'var(--text-muted)' }}>—</td>
  return (
    <td style={td}>
      <Pill ok={result.passed} label={result.passed ? 'Pass' : 'Fail'} />
      {result.feedback && <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{result.feedback}</div>}
    </td>
  )
}

function FatalRow({ f }: { f: import('@/lib/audits/compare.service').ComparisonFatalRow }) {
  const rowStyle: React.CSSProperties = f.differs
    ? { background: 'color-mix(in srgb, var(--alert) 7%, transparent)', borderLeft: '3px solid var(--alert)' }
    : {}
  return (
    <tr style={rowStyle}>
      <td style={td}>
        <div style={{ fontWeight: 600 }}>{f.description}</div>
        <div style={{ fontSize: '11px', color: f.severity === 'critical' ? 'var(--alert)' : 'var(--highlight)', textTransform: 'uppercase' }}>{f.severity}</div>
      </td>
      <FatalCell result={f.original} />
      <FatalCell result={f.reaudit} />
    </tr>
  )
}

function FatalCell({ result }: { result: { ticked: boolean; feedback: string | null } }) {
  return (
    <td style={td}>
      <Pill ok={!result.ticked} label={result.ticked ? 'Ticked' : 'Not ticked'} />
      {result.feedback && <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{result.feedback}</div>}
    </td>
  )
}

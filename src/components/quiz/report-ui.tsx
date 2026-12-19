import { card } from '@/components/quiz/ui'
import { LOW_ATTENDANCE, SCORE_NOTE, highlights, pct, score, type SummaryRow } from '@/lib/quiz/report-shared'

const cell = { padding: '10px 12px', fontSize: '13.5px', borderTop: '1px solid var(--border)', verticalAlign: 'middle' } as const
const head = { padding: '9px 12px', fontSize: '12px', fontWeight: 700, color: 'var(--brand)', background: 'var(--brand-light)', textAlign: 'left', whiteSpace: 'nowrap' } as const

export function ReportBanner({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div style={{ display: 'flex', gap: '14px', alignItems: 'center', padding: '20px 22px', borderRadius: '16px', background: 'linear-gradient(120deg, #304090, #C02080)', color: '#fff', marginBottom: '16px' }}>
      <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/shikho-logo.png" alt="Shikho" width={32} height={32} />
      </div>
      <div>
        <h1 style={{ fontSize: '21px', fontWeight: 700, margin: 0, lineHeight: 1.3 }}>{title}</h1>
        <p style={{ fontSize: '13px', margin: '2px 0 0' }}>{subtitle}</p>
      </div>
    </div>
  )
}

export function KpiRow({ items }: { items: { label: string; value: string; color: string; sub?: string }[] }) {
  return (
    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
      {items.map((k) => (
        <div key={k.label} style={{ ...card, flex: 1, minWidth: '150px', textAlign: 'center', borderTop: `4px solid ${k.color}` }}>
          <div style={{ fontSize: '30px', fontWeight: 700, color: k.color, lineHeight: 1.2 }}>{k.value}</div>
          <div style={{ fontSize: '13px', fontWeight: 600 }}>{k.label}</div>
          {k.sub && <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{k.sub}</div>}
        </div>
      ))}
    </div>
  )
}

export function Highlights({ rows }: { rows: SummaryRow[] }) {
  const items = highlights(rows)
  if (!items.length) return null
  return (
    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
      {items.map((i) => (
        <div key={i.label} style={{ flex: 1, minWidth: '190px', borderRadius: '12px', padding: '10px 14px', background: i.tone === 'good' ? 'var(--status-green-light)' : 'var(--alert-light)' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: i.tone === 'good' ? 'var(--status-green)' : 'var(--alert)' }}>{i.tone === 'good' ? '▲' : '▼'} {i.label}</div>
          <div style={{ fontSize: '14px', fontWeight: 600 }}>{i.value}</div>
        </div>
      ))}
    </div>
  )
}

function Row({ r, total }: { r: SummaryRow; total?: boolean }) {
  const value = pct(r.attempted, r.audience)
  const low = value < LOW_ATTENDANCE
  const style = total ? { ...cell, borderTop: '2px solid var(--brand)', fontWeight: 700 } : cell
  return (
    <tr>
      <td style={style}>{r.label}{r.sub && <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 400 }}>{r.sub}</div>}</td>
      <td style={{ ...style, whiteSpace: 'nowrap' }}>{r.attempted} of {r.audience}</td>
      <td style={{ ...style, width: '34%', minWidth: '150px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '42px', fontWeight: 700, color: low ? 'var(--alert)' : undefined }}>{value}%</span>
          <span style={{ flex: 1, height: '8px', borderRadius: '999px', background: 'var(--border)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.min(100, value)}%`, background: low ? 'var(--alert)' : 'var(--brand)', borderRadius: '999px' }} />
          </span>
        </div>
      </td>
      <td style={{ ...style, textAlign: 'right', fontWeight: 700, fontSize: '15px' }}>{score(r.avg)}</td>
    </tr>
  )
}

export function SummaryCard({ title, first, attendedHead, rows, total }: { title: string; first: string; attendedHead: string; rows: SummaryRow[]; total: SummaryRow }) {
  return (
    <div style={{ ...card, marginBottom: '16px' }}>
      <h2 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 10px' }}>{title}</h2>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={head}>{first}</th><th style={head}>{attendedHead}</th><th style={head}>Attendance</th><th style={{ ...head, textAlign: 'right' }}>Average score</th></tr></thead>
          <tbody>{rows.map((r) => <Row key={`${r.label}-${r.sub ?? ''}`} r={r} />)}<Row r={total} total /></tbody>
        </table>
      </div>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '8px 0 0' }}>{SCORE_NOTE}</p>
    </div>
  )
}

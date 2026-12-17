import Link from 'next/link'

export interface Bar { key: string; label: string; value: number | null; color: string; href?: string; valueText?: string }

/** Plain-CSS bar chart, score on top of each bar (0–100). value null = a missed item: a short red stub labelled "Missed". */
export function BarChart({ bars, legend }: { bars: Bar[]; legend: string }) {
  const MAX = 96
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '8px', height: `${MAX + 40}px`, marginTop: '12px' }}>
        {bars.map((b) => {
          const h = b.value === null ? 4 : Math.max(4, Math.round((Math.min(100, b.value) / 100) * MAX))
          const inner = (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: '3px', height: '100%', minWidth: 0 }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: b.value === null ? 'var(--alert)' : 'var(--text-primary)' }}>{b.value === null ? 'Missed' : (b.valueText ?? `${b.value}`)}</span>
              <div style={{ width: '100%', height: `${h}px`, background: b.color, borderRadius: '4px 4px 0 0' }} />
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{b.label}</span>
            </div>
          )
          return b.href
            ? <Link key={b.key} href={b.href} aria-label={`${b.label}: ${b.value ?? 'missed'}`} style={{ flex: 1, minWidth: 0, maxWidth: '64px', textDecoration: 'none', color: 'inherit', display: 'flex' }}>{inner}</Link>
            : <div key={b.key} style={{ flex: 1, minWidth: 0, maxWidth: '64px', display: 'flex' }}>{inner}</div>
        })}
      </div>
      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '8px' }}>{legend}</div>
    </div>
  )
}

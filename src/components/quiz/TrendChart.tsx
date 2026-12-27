// Plain SVG, no charting library. Both measures are percentages, so one 0–100 axis.
type Series = { label: string; color: string; dashed?: boolean; values: (number | null)[] }

export function TrendChart({ days, series }: { days: string[]; series: Series[] }) {
  const W = 900, H = 280, L = 40, R = 28, T = 22, B = 34
  const x = (i: number) => (days.length === 1 ? L + (W - L - R) / 2 : L + 16 + (i * (W - L - R - 16)) / (days.length - 1))
  const y = (v: number) => T + ((100 - v) * (H - T - B)) / 100
  const step = Math.max(1, Math.ceil(days.length / 10))
  // Every dot is labelled up to about a month; longer ranges label every 2nd, 3rd … so they stay readable.
  const valueStep = Math.max(1, Math.ceil(days.length / 31))
  const valueSize = days.length > 16 ? 10 : 12
  // The first line's numbers sit below its dots and the second's above, so they never collide
  // (attendance is never lower than the score with missed = 0).
  const solid = series.filter((s) => !s.dashed)
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <div>
      <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12.5px', marginBottom: '8px' }}>
        {series.map((s) => (
          <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '18px', borderTop: `3px ${s.dashed ? 'dashed' : 'solid'} ${s.color}` }} />{s.label}
          </span>
        ))}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', minWidth: '560px', height: 'auto' }} role="img" aria-label="Day by day trend; the same numbers are in the table below">
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border)" />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">{v}%</text>
            </g>
          ))}
          {days.map((d, i) => (i % step === 0 ? <text key={d} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--text-muted)">{label(d)}</text> : null))}
          {series.map((s) => {
            const pts = s.values.map((v, i) => (v === null ? null : { x: x(i), y: y(v), v, d: days[i]! })).filter((p) => p !== null)
            return (
              <g key={s.label}>
                <polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} />
                {!s.dashed && pts.map((p) => (
                  <circle key={p.d} cx={p.x} cy={p.y} r={4} fill={s.color} stroke="var(--paper)" strokeWidth={2}>
                    <title>{`${label(p.d)} · ${s.label}: ${Math.round(p.v)}%`}</title>
                  </circle>
                ))}
                {!s.dashed && pts.map((p, i) => (i % valueStep === 0 ? (
                  <text key={`v-${p.d}`} x={p.x} y={s === solid[0] ? p.y + 18 : p.y - 9} textAnchor="middle" fontSize={valueSize} fontWeight={600}
                    fill="var(--text-primary)" stroke="var(--paper)" strokeWidth={3} paintOrder="stroke">
                    {Math.round(p.v)}%
                  </text>
                ) : null))}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

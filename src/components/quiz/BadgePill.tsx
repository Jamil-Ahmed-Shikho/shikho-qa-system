export function BadgePill({ label, color }: { label: string; color: string }) {
  return (
    <span style={{ padding: '3px 11px', fontSize: '12px', fontWeight: 700, borderRadius: 'var(--radius-pill)', background: `${color}1A`, color, border: `1px solid ${color}55`, whiteSpace: 'nowrap' }}>
      {label}
    </span>
  )
}

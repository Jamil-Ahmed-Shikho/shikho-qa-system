import Link from 'next/link'

export interface TopRow { id: string; rank: number; name: string; value: string; isMe: boolean }

/** Top 5 plus the viewer's own row when they are further down. */
export function Top5({ title, rows, href, linkLabel, empty }: { title: string; rows: TopRow[]; href: string; linkLabel: string; empty: string }) {
  const top = rows.filter((r) => r.rank <= 5).slice(0, 6)
  const me = rows.find((r) => r.isMe && r.rank > 5)
  const line = (r: TopRow, hl: boolean) => (
    <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 6px', borderTop: '1px solid var(--border)', borderRadius: hl ? 'var(--radius-sm)' : 0, background: hl ? 'var(--accent-light)' : 'transparent', fontWeight: r.isMe ? 700 : 400 }}>
      <span style={{ width: '22px', fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)' }}>{r.rank}</span>
      <span style={{ flex: 1, fontSize: '13.5px', overflowWrap: 'anywhere' }}>{r.isMe ? 'You' : r.name}</span>
      <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{r.value}</span>
    </div>
  )
  return (
    <div>
      <h3 style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent)', textTransform: 'uppercase', margin: '0 0 6px' }}>{title}</h3>
      {top.length === 0 && !me ? <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '6px 0' }}>{empty}</p> : <>{top.map((r) => line(r, r.isMe))}{me && line(me, true)}</>}
      <Link href={href} style={{ display: 'inline-block', marginTop: '8px', fontSize: '13px', fontWeight: 600, color: 'var(--brand)', textDecoration: 'none' }}>{linkLabel} →</Link>
    </div>
  )
}

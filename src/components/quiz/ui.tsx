import type { CSSProperties } from 'react'

export const card: CSSProperties = { background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '16px 18px' }
export const input: CSSProperties = { width: '100%', padding: '9px 11px', fontSize: '14px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--paper)', color: 'var(--text-primary)', boxSizing: 'border-box', fontFamily: 'inherit' }
export const label: CSSProperties = { display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '5px' }
export const primaryBtn: CSSProperties = { padding: '9px 18px', fontSize: '14px', fontWeight: 600, color: 'white', background: 'var(--brand)', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }
export const ghostBtn: CSSProperties = { padding: '7px 13px', fontSize: '13px', fontWeight: 500, color: 'var(--brand)', background: 'var(--brand-light)', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }
export const dangerBtn: CSSProperties = { padding: '7px 13px', fontSize: '13px', fontWeight: 500, color: 'var(--alert)', background: 'var(--alert-light)', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }
export const errorBox: CSSProperties = { padding: '10px 14px', borderRadius: 'var(--radius-sm)', background: 'var(--alert-light)', border: '1px solid var(--alert)', color: 'var(--alert)', fontSize: '13.5px' }

export function Pill({ children, bg, color }: { children: React.ReactNode; bg: string; color: string }) {
  return <span style={{ padding: '3px 10px', fontSize: '12px', fontWeight: 600, borderRadius: 'var(--radius-pill)', background: bg, color, whiteSpace: 'nowrap' }}>{children}</span>
}

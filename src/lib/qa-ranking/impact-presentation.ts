// Pure "how good is this score" presentation rule, shared by the Impact Report table
// (qa-auditor-ranking/page.tsx) and the compact dashboard glance (ImpactScoreGlance) so the two
// never drift on what counts as "Excellent" vs "Needs Improvement".
export const STATUS_BANDS: { min: number; label: string; color: string }[] = [
  { min: 90, label: 'Outstanding', color: 'var(--status-green)' },
  { min: 80, label: 'Excellent', color: 'var(--status-green)' },
  { min: 70, label: 'Good', color: 'var(--brand)' },
  { min: 60, label: 'Needs Improvement', color: 'var(--highlight)' },
  { min: -Infinity, label: 'Critical', color: 'var(--alert)' },
]

export function impactStatus(score: number | null): { label: string; color: string } | null {
  if (score === null) return null
  return STATUS_BANDS.find((b) => score >= b.min) ?? null
}

export const pct = (v: number | null) => (v === null ? '—' : `${v}%`)

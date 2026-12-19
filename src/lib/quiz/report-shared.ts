// Pieces shared by the daily and weekly/monthly quiz reports (page and email).
// "Average score" is always the average of the agents who attended; who missed
// is shown by Attendance beside it, so the two are never blended into one figure.

export interface SummaryRow { label: string; sub?: string; audience: number; attempted: number; avg: number | null }

export const pct = (attempted: number, audience: number) => (audience > 0 ? Math.round((attempted / audience) * 100) : 0)
export const score = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Number(n)}%`)
/** Attendance under this is flagged. */
export const LOW_ATTENDANCE = 60
export const SCORE_NOTE = 'Average score = the average of the agents who attended. Those who missed are shown in Attendance.'

/** Highest attendance first, then highest score. */
export const byAttendance = (a: SummaryRow, b: SummaryRow) =>
  pct(b.attempted, b.audience) - pct(a.attempted, a.audience) || Number(b.avg ?? -1) - Number(a.avg ?? -1) || a.label.localeCompare(b.label)

/** Three plain facts for a reader who only looks at the top. Needs two channels to compare. */
export function highlights(rows: SummaryRow[]): { label: string; value: string; tone: 'good' | 'alert' }[] {
  if (rows.length < 2) return []
  const ranked = [...rows].sort(byAttendance)
  const scored = rows.filter((r) => r.avg !== null).sort((a, b) => Number(b.avg) - Number(a.avg))
  const best = ranked[0]
  const worst = ranked[ranked.length - 1]
  return [
    { label: 'Best attendance', value: `${best.label} · ${pct(best.attempted, best.audience)}%`, tone: 'good' as const },
    ...(scored.length ? [{ label: 'Highest score', value: `${scored[0].label} · ${score(scored[0].avg)}`, tone: 'good' as const }] : []),
    { label: 'Needs attention', value: `${worst.label} · ${pct(worst.attempted, worst.audience)}% attendance`, tone: 'alert' as const },
  ]
}

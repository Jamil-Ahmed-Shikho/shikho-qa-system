// ============================================================
// Daily Quiz report (schema_144) — types + email. Pure: data in, subject/html/text out.
// Every interpolated value is escaped.
// ============================================================

import { BRAND, emailShell, escapeHtml } from '@/lib/users/mailer'
import { highlightBlock, kpiRow, plainTable, reportButton, scoreNote, section, summaryTable } from './report-email'
import { byAttendance, type SummaryRow } from './report-shared'
import { formatDhakaDateTime } from '@/lib/dates/format'
import type { LeaderboardRow } from './badges'

export interface QuizReport {
  /** Dhaka date (YYYY-MM-DD). Every quiz starting that day is one result; an agent counts once. */
  date: string
  closed: boolean
  totals: { audience: number; attempted: number; avg_attended: number | null; avg_all: number | null; avg_secs: number | null }
  sessions: { quiz_id: string; title: string; window_start: string; window_end: string; question_count: number; audience: number; attempted: number }[]
  by_channel: { channel: string; audience: number; attempted: number; avg_attended: number | null; avg_all: number | null }[]
  by_tl: { tl_id: string | null; tl_name: string; channel: string; audience: number; attempted: number; avg_attended: number | null; avg_all: number | null }[]
  absentees: { name: string; tl_name: string; channel: string }[]
  top: { name: string; channel: string; tl_name: string; pct: number; secs: number | null }[]
  hardest: { question_text: string; answered: number; correct_pct: number }[]
  /** Added by the page/action (not the SQL): this sales week's leaderboard, top 10. */
  leaders?: LeaderEntry[]
}

export interface LeaderEntry { name: string; tl_name: string; avg: number; taken: number; total: number }

/** Top N of the (already ranked) leaderboard rows, only people who attended at least one quiz. */
export function toLeaders(rows: LeaderboardRow[], n = 10): LeaderEntry[] {
  return rows.filter((r) => r.quizzes_taken > 0).slice(0, n).map((r) => ({ name: r.agent_name, tl_name: r.team_leader_name ?? 'No Team Lead', avg: r.avg_percent, taken: r.quizzes_taken, total: r.quizzes_total }))
}

export const attendancePct = (attempted: number, audience: number) => (audience > 0 ? Math.round((attempted / audience) * 100) : 0)
export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Number(n)}%`)
export const fmtSecs = (s: number | null | undefined) => {
  if (s === null || s === undefined) return '—'
  const n = Number(s)
  return `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}`
}

export const dayTitle = (date: string) => new Date(`${date}T00:00:00+06:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })

export function quizReportSubject(r: QuizReport): string {
  const att = attendancePct(r.totals.attempted, r.totals.audience)
  return `Shikho Sales Excellence Portal — Daily Quiz Report | ${dayTitle(r.date)} | ${att}% attended`
}

export function dayRows(r: QuizReport): { channels: SummaryRow[]; teamLeads: SummaryRow[]; total: SummaryRow } {
  return {
    channels: r.by_channel.map((s) => ({ label: s.channel, audience: s.audience, attempted: s.attempted, avg: s.avg_attended })),
    teamLeads: r.by_tl.map((t) => ({ label: t.tl_name, sub: t.channel, audience: t.audience, attempted: t.attempted, avg: t.avg_attended })).sort(byAttendance),
    total: { label: 'Total', audience: r.totals.audience, attempted: r.totals.attempted, avg: r.totals.avg_attended },
  }
}

export function quizReportHtml(r: QuizReport, url: string | null): string {
  const att = attendancePct(r.totals.attempted, r.totals.audience)
  const attColor = att >= 80 ? BRAND.green : att >= 60 ? BRAND.sunrise : BRAND.coral
  const rows = dayRows(r)
  const byTlAbsent = new Map<string, string[]>()
  for (const a of r.absentees) byTlAbsent.set(a.tl_name, [...(byTlAbsent.get(a.tl_name) ?? []), a.name])
  const absentBlock = r.absentees.length === 0
    ? `<p style="font-size:13px;color:${BRAND.green};margin:0">Everyone attended.</p>`
    : [...byTlAbsent.entries()].map(([tl, names]) => `<p style="font-size:12.5px;margin:0 0 6px;color:${BRAND.ink}"><b>${escapeHtml(tl)}</b> (${names.length}): ${names.map(escapeHtml).join(', ')}</p>`).join('')
      + (r.totals.audience - r.totals.attempted > r.absentees.length ? `<p style="font-size:12px;color:${BRAND.muted};margin:4px 0 0">…and ${r.totals.audience - r.totals.attempted - r.absentees.length} more (see the full report).</p>` : '')

  const body = `
${kpiRow([
    { label: 'Attendance', value: `${att}%`, color: attColor, sub: `${r.totals.attempted} of ${r.totals.audience} agents` },
    { label: 'Average score', value: fmt(r.totals.avg_attended), color: BRAND.indigo, sub: 'of those who attended' },
    { label: 'Average time', value: fmtSecs(r.totals.avg_secs), color: BRAND.magenta, sub: 'minutes per quiz' },
  ])}
${highlightBlock(rows.channels)}
${section('By channel')}${summaryTable('Channel', 'Attended', rows.channels, rows.total)}${scoreNote}
${r.sessions.length > 1 ? section('Quiz times') + plainTable(['Quiz', 'Live', 'Attended'], r.sessions.map((s) => [s.title, `${formatDhakaDateTime(s.window_start)} – ${formatDhakaDateTime(s.window_end)}`, `${s.attempted} of ${s.audience}`])) : ''}
${section('By Team Lead')}${summaryTable('Team Lead', 'Attended', rows.teamLeads, rows.total)}
${r.top.length ? section('Top scorers') + plainTable(['#', 'Agent', 'Team Lead', 'Score', 'Time'], r.top.map((t, i) => [i + 1, t.name, t.tl_name, fmt(t.pct), fmtSecs(t.secs)])) : ''}
${r.leaders?.length ? section('Leaderboard — this sales week so far (top 10)') + plainTable(['#', 'Agent', 'Team Lead', 'Average score', 'Quizzes attended'], r.leaders.map((l, i) => [i + 1, l.name, l.tl_name, fmt(l.avg), `${l.taken} of ${l.total}`])) : ''}
${r.hardest.length ? section('Hardest questions') + plainTable(['Question', 'Answered correctly'], r.hardest.map((q) => [q.question_text, `${q.correct_pct}% of ${q.answered}`])) : ''}
${section(`Absent — ${r.totals.audience - r.totals.attempted} agents`)}${absentBlock}
${reportButton(url)}`
  return emailShell('Daily Quiz Report', dayTitle(r.date), 'indigo', body, 680, false)
}

export function quizReportText(r: QuizReport, url: string | null): string {
  const L: string[] = [
    `Daily Quiz Report — ${dayTitle(r.date)}`,
    `Attendance ${attendancePct(r.totals.attempted, r.totals.audience)}% (${r.totals.attempted} of ${r.totals.audience}) · average score ${fmt(r.totals.avg_attended)} (those who attended) · average time ${fmtSecs(r.totals.avg_secs)}`,
    '', 'BY CHANNEL',
    ...r.by_channel.map((s) => `  ${s.channel}: ${s.attempted}/${s.audience} (${attendancePct(s.attempted, s.audience)}%) · average score ${fmt(s.avg_attended)}`),
    '', 'BY TEAM LEAD',
    ...r.by_tl.map((t) => `  ${t.tl_name} (${t.channel}): ${t.attempted}/${t.audience} (${attendancePct(t.attempted, t.audience)}%) · average score ${fmt(t.avg_attended)}`),
    '', `ABSENT (${r.totals.audience - r.totals.attempted})`,
    ...(r.absentees.length ? r.absentees.map((a) => `  ${a.name} — ${a.tl_name}`) : ['  Everyone attended.']),
  ]
  if (r.top.length) L.push('', 'TOP SCORERS', ...r.top.map((t, i) => `  ${i + 1}. ${t.name} (${t.tl_name}) ${fmt(t.pct)} in ${fmtSecs(t.secs)}`))
  if (r.leaders?.length) L.push('', 'LEADERBOARD — THIS SALES WEEK SO FAR (TOP 10)', ...r.leaders.map((l, i) => `  ${i + 1}. ${l.name} (${l.tl_name}) ${fmt(l.avg)} · ${l.taken}/${l.total} quizzes`))
  if (r.hardest.length) L.push('', 'HARDEST QUESTIONS', ...r.hardest.map((q) => `  ${q.correct_pct}% correct — ${q.question_text}`))
  if (url) L.push('', url)
  return L.join('\n')
}

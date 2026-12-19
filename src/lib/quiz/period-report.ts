// ============================================================
// Weekly / monthly Daily Quiz report (schema_146) — types + email. Pure: data in, subject/html/text out.
// ============================================================

import { BRAND, emailShell } from '@/lib/users/mailer'
import { highlightBlock, kpiRow, plainTable, reportButton, scoreNote, section, summaryTable } from './report-email'
import { byAttendance, type SummaryRow } from './report-shared'
import { attendancePct, fmt } from './report'

export type ReportPeriod = 'week' | 'last_week' | 'month' | 'last_month'
export const PERIOD_LABEL: Record<ReportPeriod, string> = { week: 'This sales week', last_week: 'Last sales week', month: 'This month', last_month: 'Last month' }
export const isReportPeriod = (v: unknown): v is ReportPeriod => typeof v === 'string' && v in PERIOD_LABEL

export interface PeriodReport {
  period: ReportPeriod
  from: string
  to: string
  totals: { quizzes: number; days: number; agents: number; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }
  days: { day: string; audience: number; attempted: number; avg_attended: number | null; avg_all: number | null }[]
  by_channel: { channel: string; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }[]
  by_tl: { tl_id: string | null; tl_name: string; channel: string; agents: number; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }[]
  most_missed: { name: string; tl_name: string; channel: string; missed: number; slots: number }[]
  top: { name: string; tl_name: string; channel: string; attended: number; slots: number; avg_all: number }[]
}

const dayLabel = (iso: string) => new Date(iso + 'T00:00:00+06:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })
export const periodRangeLabel = (r: PeriodReport) => `${dayLabel(r.from)} – ${dayLabel(r.to)}`
export { dayLabel as periodDayLabel }

export function periodReportSubject(r: PeriodReport): string {
  return `Shikho Sales Excellence Portal — Quiz ${r.period.includes('month') ? 'Monthly' : 'Weekly'} Report | ${periodRangeLabel(r)} | ${attendancePct(r.totals.attended, r.totals.slots)}% attended`
}

export function periodRows(r: PeriodReport): { channels: SummaryRow[]; teamLeads: SummaryRow[]; total: SummaryRow } {
  return {
    channels: r.by_channel.map((s) => ({ label: s.channel, audience: s.slots, attempted: s.attended, avg: s.avg_attended })),
    teamLeads: r.by_tl.map((t) => ({ label: t.tl_name, sub: `${t.channel} · ${t.agents} agents`, audience: t.slots, attempted: t.attended, avg: t.avg_attended })).sort(byAttendance),
    total: { label: 'Total', audience: r.totals.slots, attempted: r.totals.attended, avg: r.totals.avg_attended },
  }
}

export function periodReportHtml(r: PeriodReport, url: string | null): string {
  const att = attendancePct(r.totals.attended, r.totals.slots)
  const attColor = att >= 80 ? BRAND.green : att >= 60 ? BRAND.sunrise : BRAND.coral
  const rows = periodRows(r)
  const body = `
${kpiRow([
    { label: 'Attendance', value: `${att}%`, color: attColor, sub: `${r.totals.attended} of ${r.totals.slots} quiz turns` },
    { label: 'Average score', value: fmt(r.totals.avg_attended), color: BRAND.indigo, sub: 'of those who attended' },
    { label: 'Quizzes', value: String(r.totals.quizzes), color: BRAND.magenta, sub: `${r.totals.agents} agents` },
  ])}
${highlightBlock(rows.channels)}
${section('By channel')}${summaryTable('Channel', 'Quiz turns attended', rows.channels, rows.total)}${scoreNote}
${r.days.length ? section('Day by day') + summaryTable('Date', 'Attended', r.days.map((q) => ({ label: dayLabel(q.day), audience: q.audience, attempted: q.attempted, avg: q.avg_attended })), rows.total) : ''}
${section('By Team Lead')}${summaryTable('Team Lead', 'Quiz turns attended', rows.teamLeads, rows.total)}
${r.top.length ? section('Leaderboard — top 10 for the period') + plainTable(['#', 'Agent', 'Team Lead', 'Score (missed quiz = 0)', 'Quizzes attended'], r.top.map((t, i) => [i + 1, t.name, t.tl_name, fmt(t.avg_all), `${t.attended} of ${t.slots}`])) : ''}
${r.most_missed.length ? section('Missed the most quizzes') + plainTable(['Agent', 'Team Lead', 'Channel', 'Missed'], r.most_missed.map((m) => [m.name, m.tl_name, m.channel, `${m.missed} of ${m.slots}`])) : ''}
${reportButton(url)}`
  return emailShell(r.period.includes('month') ? 'Monthly Quiz Report' : 'Weekly Quiz Report', periodRangeLabel(r), 'indigo', body, 680, false)
}

export function periodReportText(r: PeriodReport, url: string | null): string {
  const L = [
    `${r.period.includes('month') ? 'Monthly' : 'Weekly'} Quiz Report — ${periodRangeLabel(r)}`,
    `${r.totals.quizzes} quizzes · attendance ${attendancePct(r.totals.attended, r.totals.slots)}% · average score ${fmt(r.totals.avg_attended)} (those who attended)`,
    '', 'DAY BY DAY', ...r.days.map((q) => `  ${dayLabel(q.day)}: ${q.attempted}/${q.audience} · average score ${fmt(q.avg_attended)}`),
    '', 'BY CHANNEL', ...r.by_channel.map((s) => `  ${s.channel}: ${attendancePct(s.attended, s.slots)}% attended · average score ${fmt(s.avg_attended)}`),
    '', 'BY TEAM LEAD', ...r.by_tl.map((t) => `  ${t.tl_name} (${t.channel}): ${attendancePct(t.attended, t.slots)}% attended · average score ${fmt(t.avg_attended)}`),
  ]
  if (r.top.length) L.push('', 'LEADERBOARD — TOP 10', ...r.top.map((t, i) => `  ${i + 1}. ${t.name} (${t.tl_name}) ${fmt(t.avg_all)} · ${t.attended}/${t.slots}`))
  if (r.most_missed.length) L.push('', 'MISSED THE MOST', ...r.most_missed.map((m) => `  ${m.name} (${m.tl_name}): ${m.missed} of ${m.slots}`))
  if (url) L.push('', url)
  return L.join('\n')
}

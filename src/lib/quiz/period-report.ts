// ============================================================
// Weekly / monthly Daily Quiz report (schema_146) — types + email. Pure: data in, subject/html/text out.
// ============================================================

import { BRAND, emailShell, escapeHtml } from '@/lib/users/mailer'
import { attendancePct, fmt } from './report'

export type ReportPeriod = 'week' | 'last_week' | 'month' | 'last_month'
export const PERIOD_LABEL: Record<ReportPeriod, string> = { week: 'This sales week', last_week: 'Last sales week', month: 'This month', last_month: 'Last month' }
export const isReportPeriod = (v: unknown): v is ReportPeriod => typeof v === 'string' && v in PERIOD_LABEL

export interface PeriodReport {
  period: ReportPeriod
  from: string
  to: string
  totals: { quizzes: number; agents: number; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }
  quizzes: { quiz_id: string; title: string; window_start: string; audience: number; attempted: number; avg_attended: number | null; avg_all: number | null }[]
  by_site: { site: string; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }[]
  by_tl: { tl_id: string | null; tl_name: string; site: string; agents: number; slots: number; attended: number; avg_attended: number | null; avg_all: number | null }[]
  most_missed: { name: string; tl_name: string; site: string; missed: number; slots: number }[]
  top: { name: string; tl_name: string; site: string; attended: number; slots: number; avg_all: number }[]
}

const dayLabel = (iso: string) => new Date(iso + 'T00:00:00+06:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })
const dtLabel = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
export const periodRangeLabel = (r: PeriodReport) => `${dayLabel(r.from)} – ${dayLabel(r.to)}`
export { dtLabel as periodDayLabel }

export function periodReportSubject(r: PeriodReport): string {
  return `Shikho Sales Excellence Portal — Quiz ${r.period.includes('month') ? 'Monthly' : 'Weekly'} Report | ${periodRangeLabel(r)} | ${attendancePct(r.totals.attended, r.totals.slots)}% attended`
}

const th = `padding:6px 8px;text-align:left;font-size:11.5px;color:${BRAND.muted};border-bottom:1px solid ${BRAND.border};font-weight:600`
const td = `padding:6px 8px;font-size:13px;color:${BRAND.ink};border-bottom:1px solid ${BRAND.border}`
const h = (t: string) => `<h3 style="margin:22px 0 8px;font-size:14px;color:${BRAND.indigo}">${escapeHtml(t)}</h3>`
const kpi = (label: string, value: string, color: string) => `<td style="padding:10px;text-align:center;background:${BRAND.surface};border-radius:10px"><div style="font-size:22px;font-weight:700;color:${color}">${escapeHtml(value)}</div><div style="font-size:11.5px;color:${BRAND.muted}">${escapeHtml(label)}</div></td>`
const table = (head: string[], body: string[]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${head.map((x) => `<th style="${th}">${escapeHtml(x)}</th>`).join('')}</tr>${body.join('')}</table>`
const row = (cells: (string | number)[]) => `<tr>${cells.map((c) => `<td style="${td}">${escapeHtml(String(c))}</td>`).join('')}</tr>`

export function periodReportHtml(r: PeriodReport, url: string | null): string {
  const att = attendancePct(r.totals.attended, r.totals.slots)
  const attColor = att >= 80 ? BRAND.green : att >= 60 ? BRAND.sunrise : BRAND.coral
  const body = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate"><tr>
${kpi('Quizzes', String(r.totals.quizzes), BRAND.indigo)}${kpi('Attendance', `${att}%`, attColor)}${kpi('Avg score (attended)', fmt(r.totals.avg_attended), BRAND.indigo)}${kpi('Avg score (all, absent = 0)', fmt(r.totals.avg_all), BRAND.magenta)}
</tr></table>
<p style="font-size:12.5px;color:${BRAND.muted};margin:8px 0 0">${escapeHtml(periodRangeLabel(r))} · ${r.totals.agents} agents · ${r.totals.attended} of ${r.totals.slots} quiz slots attended · closed quizzes only</p>
${r.quizzes.length ? h('Quiz by quiz') + table(['Date', 'Quiz', 'Attended', 'Avg (attended)', 'Avg (all)'], r.quizzes.map((q) => row([dtLabel(q.window_start), q.title, `${q.attempted}/${q.audience} (${attendancePct(q.attempted, q.audience)}%)`, fmt(q.avg_attended), fmt(q.avg_all)]))) : ''}
${h('By site')}${table(['Site', 'Attended', 'Attendance', 'Avg (attended)', 'Avg (all)'], r.by_site.map((s) => row([s.site, `${s.attended}/${s.slots}`, `${attendancePct(s.attended, s.slots)}%`, fmt(s.avg_attended), fmt(s.avg_all)])))}
${h('By Team Lead')}${table(['Team Lead', 'Site', 'Agents', 'Attendance', 'Avg (attended)', 'Avg (all)'], r.by_tl.map((t) => row([t.tl_name, t.site, t.agents, `${attendancePct(t.attended, t.slots)}%`, fmt(t.avg_attended), fmt(t.avg_all)])))}
${r.top.length ? h('Leaderboard — top 10 for the period') + table(['#', 'Agent', 'Team Lead', 'Avg score', 'Quizzes'], r.top.map((t, i) => row([i + 1, t.name, t.tl_name, fmt(t.avg_all), `${t.attended}/${t.slots}`]))) : ''}
${r.most_missed.length ? h('Missed the most quizzes') + table(['Agent', 'Team Lead', 'Site', 'Missed'], r.most_missed.map((m) => row([m.name, m.tl_name, m.site, `${m.missed} of ${m.slots}`]))) : ''}
${url ? `<p style="margin:24px 0 0;text-align:center"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 22px;background:${BRAND.indigo};color:#fff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:600">Open the full report</a></p>` : ''}`
  return emailShell(r.period.includes('month') ? 'Monthly Quiz Report' : 'Weekly Quiz Report', periodRangeLabel(r), att >= 60 ? 'indigo' : 'sunrise', body, 680)
}

export function periodReportText(r: PeriodReport, url: string | null): string {
  const L = [
    `${r.period.includes('month') ? 'Monthly' : 'Weekly'} Quiz Report — ${periodRangeLabel(r)}`,
    `${r.totals.quizzes} quizzes · attendance ${attendancePct(r.totals.attended, r.totals.slots)}% · avg ${fmt(r.totals.avg_attended)} (attended) / ${fmt(r.totals.avg_all)} (all, absent = 0)`,
    '', 'QUIZ BY QUIZ', ...r.quizzes.map((q) => `  ${dtLabel(q.window_start)} ${q.title}: ${q.attempted}/${q.audience} · avg ${fmt(q.avg_attended)} / all ${fmt(q.avg_all)}`),
    '', 'BY SITE', ...r.by_site.map((s) => `  ${s.site}: ${attendancePct(s.attended, s.slots)}% attended · avg ${fmt(s.avg_attended)} / all ${fmt(s.avg_all)}`),
    '', 'BY TEAM LEAD', ...r.by_tl.map((t) => `  ${t.tl_name} (${t.site}): ${attendancePct(t.attended, t.slots)}% attended · avg ${fmt(t.avg_attended)} / all ${fmt(t.avg_all)}`),
  ]
  if (r.top.length) L.push('', 'LEADERBOARD — TOP 10', ...r.top.map((t, i) => `  ${i + 1}. ${t.name} (${t.tl_name}) ${fmt(t.avg_all)} · ${t.attended}/${t.slots}`))
  if (r.most_missed.length) L.push('', 'MISSED THE MOST', ...r.most_missed.map((m) => `  ${m.name} (${m.tl_name}): ${m.missed} of ${m.slots}`))
  if (url) L.push('', url)
  return L.join('\n')
}

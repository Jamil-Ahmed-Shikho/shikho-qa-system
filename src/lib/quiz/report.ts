// ============================================================
// Daily Quiz report (schema_144) — types + email. Pure: data in, subject/html/text out.
// Every interpolated value is escaped.
// ============================================================

import { BRAND, emailShell, escapeHtml } from '@/lib/users/mailer'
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

const th = `padding:6px 8px;text-align:left;font-size:11.5px;color:${BRAND.muted};border-bottom:1px solid ${BRAND.border};font-weight:600`
const td = `padding:6px 8px;font-size:13px;color:${BRAND.ink};border-bottom:1px solid ${BRAND.border}`
const h = (t: string) => `<h3 style="margin:22px 0 8px;font-size:14px;color:${BRAND.indigo}">${escapeHtml(t)}</h3>`

function kpi(label: string, value: string, color: string): string {
  return `<td style="padding:10px;text-align:center;background:${BRAND.surface};border-radius:10px"><div style="font-size:22px;font-weight:700;color:${color}">${escapeHtml(value)}</div><div style="font-size:11.5px;color:${BRAND.muted}">${escapeHtml(label)}</div></td>`
}

export function quizReportHtml(r: QuizReport, url: string | null): string {
  const att = attendancePct(r.totals.attempted, r.totals.audience)
  const attColor = att >= 80 ? BRAND.green : att >= 60 ? BRAND.sunrise : BRAND.coral
  const rows = (items: string[]) => items.join('')
  const channelRows = r.by_channel.map((s) => `<tr><td style="${td}">${escapeHtml(s.channel)}</td><td style="${td}">${s.attempted}/${s.audience}</td><td style="${td}">${attendancePct(s.attempted, s.audience)}%</td><td style="${td}">${fmt(s.avg_attended)}</td><td style="${td}">${fmt(s.avg_all)}</td></tr>`)
  const sessionRows = r.sessions.map((s) => `<tr><td style="${td}">${escapeHtml(s.title)}</td><td style="${td}">${escapeHtml(formatDhakaDateTime(s.window_start))} – ${escapeHtml(formatDhakaDateTime(s.window_end))}</td><td style="${td}">${s.attempted}/${s.audience}</td></tr>`)
  const tlRows = r.by_tl.map((t) => {
    const a = attendancePct(t.attempted, t.audience)
    return `<tr><td style="${td}">${escapeHtml(t.tl_name)}</td><td style="${td}">${escapeHtml(t.channel)}</td><td style="${td};color:${a < 60 ? BRAND.coral : BRAND.ink};font-weight:${a < 60 ? 700 : 400}">${t.attempted}/${t.audience} (${a}%)</td><td style="${td}">${fmt(t.avg_attended)}</td><td style="${td}">${fmt(t.avg_all)}</td></tr>`
  })
  const byTlAbsent = new Map<string, string[]>()
  for (const a of r.absentees) byTlAbsent.set(a.tl_name, [...(byTlAbsent.get(a.tl_name) ?? []), a.name])
  const absentBlock = r.absentees.length === 0
    ? `<p style="font-size:13px;color:${BRAND.green};margin:0">Everyone attended.</p>`
    : [...byTlAbsent.entries()].map(([tl, names]) => `<p style="font-size:13px;margin:0 0 6px;color:${BRAND.ink}"><b>${escapeHtml(tl)}</b> (${names.length}): ${names.map(escapeHtml).join(', ')}</p>`).join('')
      + (r.totals.audience - r.totals.attempted > r.absentees.length ? `<p style="font-size:12px;color:${BRAND.muted};margin:4px 0 0">…and ${r.totals.audience - r.totals.attempted - r.absentees.length} more (see the full report).</p>` : '')
  const topRows = r.top.map((t, i) => `<tr><td style="${td}">${i + 1}</td><td style="${td}">${escapeHtml(t.name)}</td><td style="${td}">${escapeHtml(t.tl_name)}</td><td style="${td}">${fmt(t.pct)}</td><td style="${td}">${fmtSecs(t.secs)}</td></tr>`)
  const hardRows = r.hardest.map((q) => `<tr><td style="${td}">${escapeHtml(q.question_text)}</td><td style="${td};white-space:nowrap">${q.correct_pct}% correct (${q.answered})</td></tr>`)
  const table = (head: string[], body: string[]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${head.map((x) => `<th style="${th}">${escapeHtml(x)}</th>`).join('')}</tr>${rows(body)}</table>`

  const body = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate"><tr>
${kpi('Attendance', `${att}%`, attColor)}${kpi('Avg score (attended)', fmt(r.totals.avg_attended), BRAND.indigo)}${kpi('Avg score (all, absent = 0)', fmt(r.totals.avg_all), BRAND.magenta)}${kpi('Avg time', fmtSecs(r.totals.avg_secs), BRAND.ink)}
</tr></table>
<p style="font-size:12.5px;color:${BRAND.muted};margin:8px 0 0">${r.totals.attempted} of ${r.totals.audience} agents attended · ${escapeHtml(dayTitle(r.date))} · ${r.sessions.length} quiz${r.sessions.length === 1 ? '' : 'zes'}, counted as one result</p>
${h('By channel')}${table(['Channel', 'Attended', 'Attendance', 'Avg (attended)', 'Avg (all)'], channelRows)}
${r.sessions.length > 1 ? h('Quiz times') + table(['Quiz', 'Live', 'Attended'], sessionRows) : ''}
${h('By Team Lead')}${table(['Team Lead', 'Channel', 'Attended', 'Avg (attended)', 'Avg (all)'], tlRows)}
${h('Absent — scored 0')}${absentBlock}
${r.top.length ? h('Top scorers') + table(['#', 'Agent', 'Team Lead', 'Score', 'Time'], topRows) : ''}
${r.leaders?.length ? h('Leaderboard — this sales week so far (top 10)') + table(['#', 'Agent', 'Team Lead', 'Avg score', 'Quizzes'], r.leaders.map((l, i) => `<tr><td style="${td}">${i + 1}</td><td style="${td}">${escapeHtml(l.name)}</td><td style="${td}">${escapeHtml(l.tl_name)}</td><td style="${td}">${fmt(l.avg)}</td><td style="${td}">${l.taken}/${l.total}</td></tr>`)) : ''}
${r.hardest.length ? h('Hardest questions') + table(['Question', 'Result'], hardRows) : ''}
${url ? `<p style="margin:24px 0 0;text-align:center"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 22px;background:${BRAND.indigo};color:#fff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:600">Open the full report</a></p>` : ''}`
  return emailShell('Daily Quiz Report', dayTitle(r.date), att >= 60 ? 'indigo' : 'sunrise', body, 640)
}

export function quizReportText(r: QuizReport, url: string | null): string {
  const L: string[] = [
    `Daily Quiz Report — ${dayTitle(r.date)}`,
    `Attendance ${attendancePct(r.totals.attempted, r.totals.audience)}% (${r.totals.attempted} of ${r.totals.audience}) · avg score ${fmt(r.totals.avg_attended)} (attended) / ${fmt(r.totals.avg_all)} (all, absent = 0) · avg time ${fmtSecs(r.totals.avg_secs)}`,
    '', 'BY CHANNEL',
    ...r.by_channel.map((s) => `  ${s.channel}: ${s.attempted}/${s.audience} (${attendancePct(s.attempted, s.audience)}%) · avg ${fmt(s.avg_attended)} / all ${fmt(s.avg_all)}`),
    '', 'BY TEAM LEAD',
    ...r.by_tl.map((t) => `  ${t.tl_name} (${t.channel}): ${t.attempted}/${t.audience} (${attendancePct(t.attempted, t.audience)}%) · avg ${fmt(t.avg_attended)} / all ${fmt(t.avg_all)}`),
    '', `ABSENT (${r.totals.audience - r.totals.attempted})`,
    ...(r.absentees.length ? r.absentees.map((a) => `  ${a.name} — ${a.tl_name}`) : ['  Everyone attended.']),
  ]
  if (r.top.length) L.push('', 'TOP SCORERS', ...r.top.map((t, i) => `  ${i + 1}. ${t.name} (${t.tl_name}) ${fmt(t.pct)} in ${fmtSecs(t.secs)}`))
  if (r.leaders?.length) L.push('', 'LEADERBOARD — THIS SALES WEEK SO FAR (TOP 10)', ...r.leaders.map((l, i) => `  ${i + 1}. ${l.name} (${l.tl_name}) ${fmt(l.avg)} · ${l.taken}/${l.total} quizzes`))
  if (r.hardest.length) L.push('', 'HARDEST QUESTIONS', ...r.hardest.map((q) => `  ${q.correct_pct}% correct — ${q.question_text}`))
  if (url) L.push('', url)
  return L.join('\n')
}

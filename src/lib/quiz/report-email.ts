// Email building blocks for the quiz reports: brand colours, table layout only
// (Outlook ignores flex/grid). Every value is escaped here.

import { BRAND, escapeHtml } from '@/lib/users/mailer'
import { LOW_ATTENDANCE, SCORE_NOTE, highlights, pct, score, type SummaryRow } from './report-shared'

const th = `padding:9px 10px;text-align:left;font-size:11.5px;color:${BRAND.indigo};background:${BRAND.surface};font-weight:700`
const td = `padding:9px 10px;font-size:13px;color:${BRAND.ink};border-bottom:1px solid ${BRAND.border}`

export const section = (title: string) =>
  `<h3 style="margin:28px 0 10px;font-size:15px;color:${BRAND.ink};border-left:4px solid ${BRAND.magenta};padding-left:10px">${escapeHtml(title)}</h3>`

export function kpiRow(items: { label: string; value: string; color: string; sub?: string }[]): string {
  const width = Math.floor(100 / items.length)
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="border-collapse:separate;table-layout:fixed"><tr>${items.map((k) => `<td width="${width}%" valign="top" style="padding:14px 8px;text-align:center;background:${BRAND.surface};border-radius:12px;border-top:4px solid ${k.color}"><div style="font-size:26px;font-weight:700;color:${k.color};line-height:1.2">${escapeHtml(k.value)}</div><div style="font-size:12px;font-weight:600;color:${BRAND.ink}">${escapeHtml(k.label)}</div>${k.sub ? `<div style="font-size:11px;color:${BRAND.muted}">${escapeHtml(k.sub)}</div>` : ''}</td>`).join('')}</tr></table>`
}

export function highlightBlock(rows: SummaryRow[]): string {
  const items = highlights(rows)
  if (!items.length) return ''
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px">${items.map((i) => `<tr><td style="padding:3px 0;font-size:13px;color:${BRAND.ink}"><span style="color:${i.tone === 'good' ? BRAND.green : BRAND.coral};font-weight:700">${i.tone === 'good' ? '&#9650;' : '&#9660;'} ${escapeHtml(i.label)}:</span> ${escapeHtml(i.value)}</td></tr>`).join('')}</table>`
}

function attendanceBar(value: number): string {
  const low = value < LOW_ATTENDANCE
  const color = low ? BRAND.coral : BRAND.indigo
  const fill = Math.max(0, Math.min(100, value))
  const cell = (w: number, bg: string) => (w > 0 ? `<td width="${w}%" height="8" style="background:${bg};font-size:0;line-height:0">&nbsp;</td>` : '')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="44" style="font-size:13px;font-weight:700;color:${low ? BRAND.coral : BRAND.ink}">${value}%</td><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cell(fill, color)}${cell(100 - fill, BRAND.border)}</tr></table></td></tr></table>`
}

/** Channel / Team Lead table: agents attended, attendance bar, average score, total row. */
export function summaryTable(first: string, attendedHead: string, rows: SummaryRow[], total: SummaryRow): string {
  const line = (r: SummaryRow, isTotal: boolean) => {
    const style = isTotal ? `${td};font-weight:700;border-top:2px solid ${BRAND.indigo};border-bottom:none` : td
    return `<tr><td style="${style}">${escapeHtml(r.label)}${r.sub ? `<div style="font-size:11px;color:${BRAND.muted};font-weight:400">${escapeHtml(r.sub)}</div>` : ''}</td><td style="${style};white-space:nowrap">${r.attempted} of ${r.audience}</td><td style="${style}" width="34%">${attendanceBar(pct(r.attempted, r.audience))}</td><td style="${style};text-align:right;font-weight:700">${score(r.avg)}</td></tr>`
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><th style="${th}">${escapeHtml(first)}</th><th style="${th}">${escapeHtml(attendedHead)}</th><th style="${th}">Attendance</th><th style="${th};text-align:right">Average score</th></tr>${rows.map((r) => line(r, false)).join('')}${line(total, true)}</table>`
}

export const scoreNote = `<p style="margin:8px 0 0;font-size:11.5px;color:${BRAND.muted}">${escapeHtml(SCORE_NOTE)} Attendance under ${LOW_ATTENDANCE}% is shown in red.</p>`

export function plainTable(head: string[], rows: (string | number)[][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${head.map((x) => `<th style="${th}">${escapeHtml(x)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td style="${td}">${escapeHtml(String(c))}</td>`).join('')}</tr>`).join('')}</table>`
}

export const reportButton = (url: string | null) =>
  url ? `<p style="margin:26px 0 0;text-align:center"><a href="${escapeHtml(url)}" style="display:inline-block;padding:11px 24px;background:${BRAND.indigo};color:#fff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:600">Open the full report</a></p>` : ''

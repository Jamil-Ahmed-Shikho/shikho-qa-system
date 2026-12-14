// ============================================================
// SHIKHO SALES EXCELLENCE PORTAL — PIP exclusion digest (2026-12-13)
// Jamil's own line manager (ishmam@shikho.com) wants to know, once per
// cycle at publish time, which agents a Manager asked to have excluded
// from the PIP list, and why — a separate email from the ordinary
// publish notifications (notification-email.ts), scoped specifically
// to MANAGER-REQUESTED exclusions that were actually accepted
// (pip_manager_requests, schema_043) — not every exclusion however it
// happened (a direct QA exclude with no Manager request involved is
// out of scope, per Jamil's own wording: "based on managers request").
// Pure: turns already-loaded rows into subject + HTML + plain text,
// same shape as notification-email.ts.
// ============================================================

import { BRAND, emailShell, escapeHtml } from '@/lib/users/mailer'

export interface ExclusionRow {
  agentName: string
  teamName: string | null
  siteName: string | null
  reason: string
  requestedByName: string
  decidedByName: string
  decidedAt: string
}

export interface ExclusionDigestInput {
  /** Already formatted, e.g. "12 Jan 2027 – 1 Feb 2027". */
  label: string
  rows: ExclusionRow[]
}

function fmtDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' }).format(new Date(iso))
}

export function exclusionDigestSubject(i: ExclusionDigestInput): string {
  return `PIP Exclusions | ${i.rows.length} ${i.rows.length === 1 ? 'Agent' : 'Agents'} | ${i.label}`
}

export function exclusionDigestText(i: ExclusionDigestInput): string {
  const lines = [
    `${i.rows.length} ${i.rows.length === 1 ? 'agent was' : 'agents were'} excluded from the PIP list for ${i.label}, on a Manager's request:`,
    '',
  ]
  for (const r of i.rows) {
    lines.push(`${r.agentName}${r.teamName ? ` (${[r.teamName, r.siteName].filter(Boolean).join(', ')})` : ''}`)
    lines.push(`  Requested by: ${r.requestedByName}`)
    lines.push(`  Reason: ${r.reason}`)
    lines.push(`  Decided by: ${r.decidedByName} on ${fmtDateTime(r.decidedAt)}`)
    lines.push('')
  }
  return lines.join('\n')
}

export function exclusionDigestHtml(i: ExclusionDigestInput): string {
  const items = i.rows
    .map((r) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #EAEBF2">
          <div style="font-weight:600;font-size:14px">${escapeHtml(r.agentName)}</div>
          <div style="font-size:12px;color:#898EA4;margin-top:2px">${escapeHtml([r.teamName, r.siteName].filter(Boolean).join(' · ') || '')}</div>
          <div style="font-size:13px;margin-top:6px"><b>Requested by</b> ${escapeHtml(r.requestedByName)}</div>
          <div style="font-size:13px;margin-top:2px"><b>Reason</b> ${escapeHtml(r.reason)}</div>
          <div style="font-size:12px;color:#898EA4;margin-top:4px">Decided by ${escapeHtml(r.decidedByName)} on ${fmtDateTime(r.decidedAt)}</div>
        </td>
      </tr>`)
    .join('')
  const body = `
    <p style="margin:0 0 16px"><b>${i.rows.length}</b> ${i.rows.length === 1 ? 'agent was' : 'agents were'} excluded from the PIP list for <b>${escapeHtml(i.label)}</b>, on a Manager's request.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%">${items}</table>`
  return emailShell('PIP exclusions this cycle', i.label, 'sunrise', body, 480)
}

export const DIGEST_ACCENT = BRAND.sunrise

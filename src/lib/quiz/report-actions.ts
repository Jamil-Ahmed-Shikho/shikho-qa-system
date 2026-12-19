'use server'
// ============================================================
// Daily Quiz report — manual "Send report" (schema_144). { ok, error } results, never throw.
// QUIZ_REPORT_MODE: unset/anything else = off; test = only QUIZ_REPORT_TEST_RECIPIENTS; live = the real list.
// Live recipients (Jamil, 2026-12-17): To = the group sales.excellence@shikho.com + the COO;
// Cc = the Team Leads of the agents in the quiz and their Managers (real logins only).
// ============================================================

import { getAuthUser } from '@/lib/auth/auth.service'
import { getSupabaseAdmin, getSupabaseServer } from '@/lib/supabase/server'
import { parseNotifyMode, parseNotifyTestRecipients } from '@/lib/pip/notification-runner'
import { writeAuditLogs } from '@/lib/users/audit-log'
import { sendCampaignMistakeReportEmail } from '@/lib/users/mailer'
import { isReportPeriod, periodReportHtml, periodReportSubject, periodReportText, type PeriodReport } from './period-report'
import { loadLeaderboard } from './quiz.service'
import { toLeaders, quizReportHtml, quizReportSubject, quizReportText, type QuizReport } from './report'

type Fail = { ok: false; error: string }

// Overridable so local testing can never reach the real inboxes; unset = the real addresses.
const GROUP_TO = (process.env.QUIZ_REPORT_GROUP_TO ?? '').trim() || 'sales.excellence@shikho.com'
const COO_TO = (process.env.QUIZ_REPORT_COO_TO ?? '').trim() || 'ishmam@shikho.com'

const hasRealLogin = (u: { is_active: boolean | null; account_status: string | null; email: string | null }) =>
  !!u.is_active && u.account_status === 'active' && !!u.email

/** Real-login Team Leads (by id) and their Managers, lower-cased. */
async function resolveTlManagerCc(tlIds: string[]): Promise<string[]> {
  const admin = getSupabaseAdmin()
  const cc = new Set<string>()
  if (tlIds.length) {
    const { data: tls } = await admin.from('users').select('email, is_active, account_status, manager_id').in('id', tlIds)
    for (const t of tls ?? []) if (hasRealLogin(t)) cc.add((t.email as string).toLowerCase())
    const mgrIds = [...new Set((tls ?? []).map((t) => t.manager_id).filter((x): x is string => !!x))]
    if (mgrIds.length) {
      const { data: ms } = await admin.from('users').select('email, is_active, account_status').in('id', mgrIds)
      for (const m of ms ?? []) if (hasRealLogin(m)) cc.add((m.email as string).toLowerCase())
    }
  }
  return [...cc]
}

export async function sendDayReportAction(date: string): Promise<{ ok: true; mode: 'test' | 'live'; to: string[]; cc: string[] } | Fail> {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'Please sign in again.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Unknown date.' }
  const supabase = await getSupabaseServer()
  const { data: can } = await supabase.rpc('can_manage_quizzes')
  if (can !== true) return { ok: false, error: 'You don\'t have access to send quiz reports.' }

  const { data, error } = await supabase.rpc('quiz_day_report', { p_date: date })
  if (error) return { ok: false, error: `Could not build the report: ${error.message}` }
  const report = data as QuizReport | null
  if (!report) return { ok: false, error: 'There is no published quiz on that day.' }
  report.leaders = toLeaders(await loadLeaderboard('week').catch(() => []))
  if (!report.closed) return { ok: false, error: 'A quiz from this day is still open or has not started. Send the report after the last one closes so absences are final.' }

  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  const url = base ? `${base}/quizzes/day/${date}` : null
  const subject = quizReportSubject(report), html = quizReportHtml(report, url), text = quizReportText(report, url)

  const mode = parseNotifyMode(process.env.QUIZ_REPORT_MODE)
  if (mode === 'off') return { ok: false, error: 'Quiz report emails are switched off (QUIZ_REPORT_MODE is not set). Nothing was sent.' }

  try {
    if (mode === 'test') {
      const to = parseNotifyTestRecipients(process.env.QUIZ_REPORT_TEST_RECIPIENTS)
      if (to.length === 0) return { ok: false, error: 'Test mode has no test recipients configured (QUIZ_REPORT_TEST_RECIPIENTS). Nothing was sent.' }
      await sendCampaignMistakeReportEmail(to, [], `[TEST] ${subject}`, html, text)
      await writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.report_sent', table_name: 'quizzes', record_id: null, after_data: { mode, date, to } }])
      return { ok: true, mode: 'test', to, cc: [] }
    }

    // Live: Team Leads of the agents in this quiz + their Managers.
    const tlIds = [...new Set(report.by_tl.map((t) => t.tl_id).filter((x): x is string => !!x))]
    const to = [...new Set([GROUP_TO, COO_TO].map((e) => e.toLowerCase()))]
    const ccList = (await resolveTlManagerCc(tlIds)).filter((e) => !to.includes(e))
    await sendCampaignMistakeReportEmail(to, ccList, subject, html, text)
    await writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.report_sent', table_name: 'quizzes', record_id: null, after_data: { mode, date, to, cc: ccList } }])
    return { ok: true, mode: 'live', to, cc: ccList }
  } catch (err) {
    console.error('Quiz report email failed:', err instanceof Error ? err.message : err)
    return { ok: false, error: 'The email could not be sent. Check the mail settings and try again.' }
  }
}

/** Weekly / monthly roll-up — same recipients and QUIZ_REPORT_MODE rules as the daily report. */
export async function sendPeriodReportAction(period: string): Promise<{ ok: true; mode: 'test' | 'live'; to: string[]; cc: string[] } | Fail> {
  const user = await getAuthUser()
  if (!user) return { ok: false, error: 'Please sign in again.' }
  if (!isReportPeriod(period)) return { ok: false, error: 'Unknown period.' }
  const supabase = await getSupabaseServer()
  const { data: can } = await supabase.rpc('can_manage_quizzes')
  if (can !== true) return { ok: false, error: 'You don\'t have access to send quiz reports.' }
  const { data, error } = await supabase.rpc('quiz_range_report', { p_period: period })
  if (error) return { ok: false, error: `Could not build the report: ${error.message}` }
  const report = data as PeriodReport | null
  if (!report) return { ok: false, error: 'The report could not be built.' }
  if (report.totals.quizzes === 0) return { ok: false, error: 'No closed quizzes in that period, so there is nothing to send.' }

  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  const url = base ? `${base}/quizzes/reports?period=${period}` : null
  const subject = periodReportSubject(report), html = periodReportHtml(report, url), text = periodReportText(report, url)
  const mode = parseNotifyMode(process.env.QUIZ_REPORT_MODE)
  if (mode === 'off') return { ok: false, error: 'Quiz report emails are switched off (QUIZ_REPORT_MODE is not set). Nothing was sent.' }
  const log = (m: string, to: string[], cc: string[]) => writeAuditLogs([{ actor_id: user.profile.id, action: 'quiz.period_report_sent', table_name: 'quizzes', record_id: null, after_data: { mode: m, period, from: report.from, to_date: report.to, to, cc } }])
  try {
    if (mode === 'test') {
      const to = parseNotifyTestRecipients(process.env.QUIZ_REPORT_TEST_RECIPIENTS)
      if (to.length === 0) return { ok: false, error: 'Test mode has no test recipients configured (QUIZ_REPORT_TEST_RECIPIENTS). Nothing was sent.' }
      await sendCampaignMistakeReportEmail(to, [], `[TEST] ${subject}`, html, text)
      await log(mode, to, [])
      return { ok: true, mode: 'test', to, cc: [] }
    }
    const tlIds = [...new Set(report.by_tl.map((t) => t.tl_id).filter((x): x is string => !!x))]
    const to = [...new Set([GROUP_TO, COO_TO].map((e) => e.toLowerCase()))]
    const ccList = (await resolveTlManagerCc(tlIds)).filter((e) => !to.includes(e))
    await sendCampaignMistakeReportEmail(to, ccList, subject, html, text)
    await log(mode, to, ccList)
    return { ok: true, mode: 'live', to, cc: ccList }
  } catch (err) {
    console.error('Quiz period report email failed:', err instanceof Error ? err.message : err)
    return { ok: false, error: 'The email could not be sent. Check the mail settings and try again.' }
  }
}

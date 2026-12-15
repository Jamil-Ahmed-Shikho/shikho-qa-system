// ============================================================
// SHIKHO QA SYSTEM — side-by-side comparison of an audit and its re-audit
// (the Deputy Manager's own calibration re-audit, or a Review Request's
// re-audit). Read-only; runs as the signed-in user, so RLS decides what
// they can see of EACH audit independently — a viewer who can't read one
// side gets a thrown error (shown as "could not load"), never a silently
// one-sided or empty comparison.
// ============================================================

import { getSupabaseServer } from '@/lib/supabase/server'
import { getRubricTree } from '@/lib/rubrics/rubrics.service'

export interface ComparisonSide {
  id: string
  auditorName: string | null
  scorePercent: number | null
  passed: boolean | null
  criticalFail: boolean
  submittedAt: string | null
  status: string
}

export interface ComparisonParameterRow {
  parameterId: string
  categoryName: string
  parameterName: string
  points: number
  original: { passed: boolean; feedback: string | null } | null
  reaudit: { passed: boolean; feedback: string | null } | null
  differs: boolean
}

export interface ComparisonFatalRow {
  fatalId: string
  description: string
  severity: 'critical' | 'major'
  original: { ticked: boolean; feedback: string | null }
  reaudit: { ticked: boolean; feedback: string | null }
  differs: boolean
}

export interface AuditComparison {
  agentName: string
  rubricName: string
  original: ComparisonSide
  reaudit: ComparisonSide
  parameters: ComparisonParameterRow[]
  fatals: ComparisonFatalRow[]
}

type ParamResultMap = Map<string, { passed: boolean; feedback: string | null }>
type FatalResultMap = Map<string, { feedback: string | null }>

export async function loadAuditComparison(originalAuditId: string, reauditAuditId: string): Promise<AuditComparison> {
  const supabase = await getSupabaseServer()

  const { data: auditRows, error: auditsErr } = await supabase
    .from('audits')
    .select(
      'id, rubric_id, score_percent, passed, critical_fail, submitted_at, status, agent:users!audits_agent_id_fkey(name), auditor:users!audits_auditor_id_fkey(name)'
    )
    .in('id', [originalAuditId, reauditAuditId])
  if (auditsErr) throw new Error(`Could not load these audits: ${auditsErr.message}`)

  const byId = new Map((auditRows ?? []).map((r) => [r.id, r]))
  const orig = byId.get(originalAuditId)
  const re = byId.get(reauditAuditId)
  if (!orig || !re) {
    throw new Error('One of these two audits could not be found, or you do not have access to it.')
  }
  if (orig.rubric_id !== re.rubric_id) {
    // A re-audit always copies the original's rubric_id at creation (CAPA, Review Request, and the
    // Deputy Manager's calibration re-audit all do this) — if they ever differ, something upstream
    // is wrong; refuse rather than silently compare two different parameter lists.
    throw new Error('These two audits were scored against different rubric versions and cannot be compared side by side.')
  }

  const tree = await getRubricTree(orig.rubric_id)
  if (!tree) throw new Error('The rubric for these audits could not be loaded.')

  const [paramResultsRes, fatalResultsRes] = await Promise.all([
    supabase.from('audit_parameter_results').select('audit_id, parameter_id, passed, feedback').in('audit_id', [originalAuditId, reauditAuditId]),
    supabase.from('audit_fatal_results').select('audit_id, fatal_parameter_id, feedback').in('audit_id', [originalAuditId, reauditAuditId]),
  ])
  if (paramResultsRes.error) throw new Error(`Could not load scorecard results: ${paramResultsRes.error.message}`)
  if (fatalResultsRes.error) throw new Error(`Could not load fatal error results: ${fatalResultsRes.error.message}`)

  const origParams: ParamResultMap = new Map()
  const reParams: ParamResultMap = new Map()
  for (const r of paramResultsRes.data ?? []) {
    const target = r.audit_id === originalAuditId ? origParams : reParams
    target.set(r.parameter_id, { passed: r.passed, feedback: r.feedback ?? null })
  }

  const origFatals: FatalResultMap = new Map()
  const reFatals: FatalResultMap = new Map()
  for (const f of fatalResultsRes.data ?? []) {
    const target = f.audit_id === originalAuditId ? origFatals : reFatals
    target.set(f.fatal_parameter_id, { feedback: f.feedback ?? null })
  }

  const parameters: ComparisonParameterRow[] = []
  for (const cat of tree.rubric_categories) {
    for (const p of cat.rubric_parameters) {
      const o = origParams.get(p.id) ?? null
      const r = reParams.get(p.id) ?? null
      parameters.push({
        parameterId: p.id,
        categoryName: cat.name,
        parameterName: p.name,
        points: Number(p.points),
        original: o,
        reaudit: r,
        differs: (o?.passed ?? null) !== (r?.passed ?? null),
      })
    }
  }

  const fatals: ComparisonFatalRow[] = tree.fatal_parameters.map((f) => {
    const o = origFatals.get(f.id)
    const r = reFatals.get(f.id)
    return {
      fatalId: f.id,
      description: f.description,
      severity: f.severity as 'critical' | 'major',
      original: { ticked: !!o, feedback: o?.feedback ?? null },
      reaudit: { ticked: !!r, feedback: r?.feedback ?? null },
      differs: !!o !== !!r,
    }
  })

  const agent = Array.isArray(orig.agent) ? orig.agent[0] : orig.agent
  const origAuditor = Array.isArray(orig.auditor) ? orig.auditor[0] : orig.auditor
  const reAuditor = Array.isArray(re.auditor) ? re.auditor[0] : re.auditor

  const toSide = (row: typeof orig, auditorName: string | null): ComparisonSide => ({
    id: row.id,
    auditorName,
    scorePercent: row.score_percent === null ? null : Number(row.score_percent),
    passed: row.passed,
    criticalFail: row.critical_fail,
    submittedAt: row.submitted_at,
    status: row.status,
  })

  return {
    agentName: (agent as { name: string } | null)?.name ?? 'Unknown agent',
    rubricName: tree.name,
    original: toSide(orig, (origAuditor as { name: string } | null)?.name ?? null),
    reaudit: toSide(re, (reAuditor as { name: string } | null)?.name ?? null),
    parameters,
    fatals,
  }
}

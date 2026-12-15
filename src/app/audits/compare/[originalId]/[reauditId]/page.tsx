import { notFound } from 'next/navigation'
import { getAuthUser } from '@/lib/auth/auth.service'
import { BackLink } from '@/components/common/BackLink'
import { loadAuditComparison } from '@/lib/audits/compare.service'
import { ReauditComparisonView } from '@/components/audits/ReauditComparisonView'

/**
 * Side-by-side comparison of an original audit and its re-audit — reached from either the Deputy
 * Manager's calibration re-audit queue (/admin/dm-coaching), or a Review Request's "re-audit
 * submitted" line (/audits/[id]) — both now land here instead of the raw re-audit page, so the
 * reader sees where the two scorers actually disagreed instead of two unrelated scorecards.
 */
export default async function ReauditComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ originalId: string; reauditId: string }>
  searchParams: Promise<{ context?: string }>
}) {
  const { originalId, reauditId } = await params
  const { context } = await searchParams
  const [leftLabel, rightLabel] = context === 'dm' ? ['Sales Coach', 'Deputy Manager'] : ['Original audit', 'Re-audit']
  const user = await getAuthUser()
  if (!user) return null

  let comparison
  let loadError: string | null = null
  try {
    comparison = await loadAuditComparison(originalId, reauditId)
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'Could not load this comparison.'
  }

  if (!comparison && !loadError) notFound()

  return (
    <div>
      <BackLink href={`/audits/${originalId}`} label="Back to the original audit" />
      <h1 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 4px' }}>Re-audit comparison</h1>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 20px' }}>
        Every rubric parameter and fatal, both scorers&apos; outcomes next to each other.
      </p>

      {loadError ? (
        <div style={{ padding: '16px 18px', borderRadius: 'var(--radius-md)', background: 'var(--paper)', borderStyle: 'solid', borderWidth: '1px', borderColor: 'var(--alert)', color: 'var(--alert)', fontSize: '13px' }}>
          {loadError}
        </div>
      ) : (
        comparison && <ReauditComparisonView comparison={comparison} leftLabel={leftLabel} rightLabel={rightLabel} />
      )}
    </div>
  )
}

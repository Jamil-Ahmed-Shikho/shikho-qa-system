import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BackLink } from '@/components/common/BackLink'
import { ClipList } from '@/components/library/ClipList'
import { getAuthUser } from '@/lib/auth/auth.service'
import { loadClips, loadRecipients, loadWeakParameters } from '@/lib/library/service'
import { COACH_ROLES, RECOMMENDER_ROLES, REPORT_ROLES } from '@/lib/library/rules'

export default async function CallLibraryPage() {
  const user = await getAuthUser()
  if (!user) redirect('/auth/login')
  const clips = await loadClips().catch((err) => { console.error(err); return null })
  const coach = COACH_ROLES.includes(user.role)
  // Each extra fails quietly: the library itself must still open.
  const [weak, recipients] = await Promise.all([
    user.role === 'agent' ? loadWeakParameters(user.profile.id).catch((err) => { console.error(err); return [] }) : Promise.resolve([]),
    RECOMMENDER_ROLES.includes(user.role)
      ? loadRecipients({ id: user.profile.id, role: user.role }).catch((err) => { console.error(err); return [] })
      : Promise.resolve([]),
  ])

  return (
    <div>
      <BackLink href="/dashboard" label="Dashboard" />
      <div className="lib-head">
        <h1>Call Library</h1>
        {REPORT_ROLES.includes(user.role) && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {coach && <Link href="/library/suggestions" className="lib-btn lib-btn-primary"><i className="ti ti-sparkles" aria-hidden /> Suggested calls</Link>}
            {coach && <Link href="/library/coverage" className="lib-btn"><i className="ti ti-chart-bar" aria-hidden /> Clips per parameter</Link>}
            <Link href="/library/reports" className="lib-btn"><i className="ti ti-report-analytics" aria-hidden /> Reports</Link>
          </div>
        )}
      </div>
      <p className="lib-sub">
        Good parts of recent calls. Each clip stays for 60 days from the call.
        {coach && ' To add one, open a call list and choose "Add to library".'}
      </p>
      {clips === null ? (
        <p role="alert" style={{ fontSize: '14px', color: 'var(--alert)' }}>The library could not be loaded right now. This does not mean it is empty.</p>
      ) : (
        <ClipList clips={clips} myTeam={user.profile.team_name ?? null} viewerId={user.profile.id} role={user.role} weak={weak} recipients={recipients} />
      )}
    </div>
  )
}

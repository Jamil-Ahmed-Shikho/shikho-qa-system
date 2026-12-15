import { BackLink } from '@/components/common/BackLink'
import { getAuthUser } from '@/lib/auth/auth.service'
import { formatDhakaDateTime } from '@/lib/dates/format'
import {
  resolveDmTarget, loadDmCoachingCandidates, loadDmCoachingSessions, loadDmReauditCandidates, loadDmReauditQueue,
  type DmCoachingCandidate, type DmCoachingSession, type DmReauditCandidate, type DmReauditQueueRow,
} from '@/lib/dm-coaching/dm-coaching.service'
import { LogSessionButton } from '@/components/admin/dm-coaching/LogSessionButton'
import { SessionStatusActions } from '@/components/admin/dm-coaching/SessionStatusActions'
import { AssignReauditButton } from '@/components/admin/dm-coaching/AssignReauditButton'
import Link from 'next/link'

const card: React.CSSProperties = {
  padding: '16px 20px', borderRadius: 'var(--radius-lg)', background: 'var(--surface)',
  borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--border)', marginBottom: '20px',
}
const th: React.CSSProperties = { textAlign: 'left', fontSize: '12px', color: 'var(--text-muted)', padding: '6px 8px', fontWeight: 500 }
const td: React.CSSProperties = { padding: '8px', fontSize: '13px', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'var(--border)', verticalAlign: 'top' }

const TYPE_LABEL: Record<string, string> = { zero_seller: 'Zero-Seller', pip: 'PIP' }
const TYPE_COLOR: Record<string, string> = { zero_seller: 'var(--alert)', pip: 'var(--highlight)' }

function CandidateRow({ c }: { c: DmCoachingCandidate }) {
  return (
    <tr>
      <td style={td}>
        <b>{c.agentName}</b>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{[c.teamName, c.siteName].filter(Boolean).join(' · ')}</div>
      </td>
      <td style={td}>
        <span style={{ fontSize: '12px', fontWeight: 600, color: TYPE_COLOR[c.coachingType] }}>{TYPE_LABEL[c.coachingType]}</span>
      </td>
      <td style={td}>{c.context}</td>
      <td style={td}>
        {c.lastSessionAt
          ? <>{formatDhakaDateTime(c.lastSessionAt)} <span style={{ color: 'var(--text-muted)' }}>({c.lastSessionStatus})</span></>
          : <span style={{ color: 'var(--text-muted)' }}>Never</span>}
      </td>
      <td style={td}><LogSessionButton agentId={c.agentId} sessionType={c.coachingType} /></td>
    </tr>
  )
}

function SessionRow({ s }: { s: DmCoachingSession }) {
  return (
    <tr>
      <td style={td}>{s.agentName ?? '—'}</td>
      <td style={td}><span style={{ fontSize: '12px', fontWeight: 600, color: TYPE_COLOR[s.sessionType] }}>{TYPE_LABEL[s.sessionType]}</span></td>
      <td style={td}>{formatDhakaDateTime(s.scheduledAt)}</td>
      <td style={td}>
        <span style={{
          fontSize: '12px', fontWeight: 600,
          color: s.status === 'completed' ? 'var(--status-green)' : s.status === 'cancelled' ? 'var(--text-muted)' : 'var(--brand)',
        }}>
          {s.status}
        </span>
      </td>
      <td style={{ ...td, maxWidth: '220px' }}>{s.notes ?? '—'}</td>
      <td style={td}>{s.status === 'scheduled' ? <SessionStatusActions sessionId={s.id} /> : <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>—</span>}</td>
    </tr>
  )
}

function ReauditCandidateRow({ r }: { r: DmReauditCandidate }) {
  return (
    <tr>
      <td style={td}>
        <b>{r.agentName}</b>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>scored by {r.salesCoachName}</div>
      </td>
      <td style={td}>{r.scorePercent !== null ? `${r.scorePercent}%` : '—'}</td>
      <td style={td}>{formatDhakaDateTime(r.submittedAt)}</td>
      <td style={td}><AssignReauditButton auditId={r.auditId} agentName={r.agentName} /></td>
    </tr>
  )
}

function ReauditQueueRow({ r }: { r: DmReauditQueueRow }) {
  const dev = r.deviationPoints
  return (
    <tr>
      <td style={td}>
        <b>{r.agentName}</b>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>vs {r.salesCoachName} ({r.originalScore !== null ? `${r.originalScore}%` : '—'})</div>
      </td>
      <td style={td}>{formatDhakaDateTime(r.assignedAt)}</td>
      <td style={td}>
        <span style={{ fontSize: '12px', fontWeight: 600, color: r.reauditStatus === 'submitted' ? 'var(--status-green)' : 'var(--brand)' }}>
          {r.reauditStatus === 'submitted' ? 'Scored' : 'Draft'}
        </span>
      </td>
      <td style={td}>
        {dev !== null ? (
          <>
            <b style={{ color: dev <= 2 ? 'var(--status-green)' : dev >= 10 ? 'var(--alert)' : 'var(--highlight)' }}>{dev} pt</b>
            {r.qualityPct !== null && <span style={{ color: 'var(--text-muted)' }}> · {r.qualityPct}% quality</span>}
          </>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>Not scored yet</span>
        )}
      </td>
      <td style={td}>
        <Link
          href={r.reauditStatus === 'submitted' ? `/audits/compare/${r.originalAuditId}/${r.reauditAuditId}?context=dm` : `/audits/${r.reauditAuditId}`}
          style={{ color: 'var(--brand)', fontSize: '12px', textDecoration: 'underline' }}
        >
          {r.reauditStatus === 'submitted' ? 'Compare' : 'Continue scoring'}
        </Link>
      </td>
    </tr>
  )
}

export default async function DmCoachingPage() {
  const user = await getAuthUser()
  if (!user) return null

  const dm = await resolveDmTarget(user.profile.id, user.role).catch(() => null)

  return (
    <div>
      <BackLink href="/dashboard/admin" label="Admin dashboard" />
      <h1 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 6px' }}>Deputy Manager — Coaching &amp; Re-Audit</h1>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '0 0 20px' }}>
        {dm ? <>Showing <b>{dm.name}</b>&apos;s own owned-team agents.</> : 'No Deputy Manager currently owns a team — nothing to show yet.'}
      </p>

      {dm && <DmCoachingSections dmId={dm.id} />}
    </div>
  )
}

async function DmCoachingSections({ dmId }: { dmId: string }) {
  const [candidates, sessions, reauditCandidates, reauditQueue] = await Promise.all([
    loadDmCoachingCandidates(dmId).catch((err) => { console.error(err); return null }),
    loadDmCoachingSessions(dmId).catch((err) => { console.error(err); return null }),
    loadDmReauditCandidates(dmId).catch((err) => { console.error(err); return null }),
    loadDmReauditQueue(dmId).catch((err) => { console.error(err); return null }),
  ])

  return (
    <>
      <div style={card}>
        <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px' }}>Who needs coaching</h2>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
          Active Zero-Sellers across Telesales (Dhaka, Jashore) and TS3P, plus approved PIP candidates on your
          owned team(s). Logging a session is what Zero-Seller Coaching % / PIP Coaching % are scored from
          (Impact Score Portal).
        </p>
        {candidates === null ? (
          <p style={{ fontSize: '13px', color: 'var(--alert)' }}>Could not load this list right now — reload to try again.</p>
        ) : candidates.length === 0 ? (
          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Nobody on your team is currently a Zero-Seller or on an approved PIP.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Agent</th><th style={th}>Type</th><th style={th}>Why</th><th style={th}>Last session</th><th style={th}></th></tr></thead>
              <tbody>{candidates.map((c) => <CandidateRow key={`${c.agentId}-${c.coachingType}`} c={c} />)}</tbody>
            </table>
          </div>
        )}
      </div>

      <div style={card}>
        <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 12px' }}>Logged sessions</h2>
        {sessions === null ? (
          <p style={{ fontSize: '13px', color: 'var(--alert)' }}>Could not load your sessions right now — reload to try again.</p>
        ) : sessions.length === 0 ? (
          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No coaching sessions logged yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Agent</th><th style={th}>Type</th><th style={th}>When</th><th style={th}>Status</th><th style={th}>Notes</th><th style={th}></th></tr></thead>
              <tbody>{sessions.map((s) => <SessionRow key={s.id} s={s} />)}</tbody>
            </table>
          </div>
        )}
      </div>

      <div style={card}>
        <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px' }}>Assign a calibration re-audit</h2>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
          Recent real audits scored by a Sales Coach (never a Team Lead&apos;s own self-audit), across every
          channel — Telesales, CX, Retention, TS3P — not yet assigned. Scoring the re-audit yourself (hidden from
          the agent) is what Re-Audit Completion % is scored from.
        </p>
        {reauditCandidates === null ? (
          <p style={{ fontSize: '13px', color: 'var(--alert)' }}>Could not load recent audits right now — reload to try again.</p>
        ) : reauditCandidates.length === 0 ? (
          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No recent audits are available to assign right now.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Agent</th><th style={th}>Score</th><th style={th}>Submitted</th><th style={th}></th></tr></thead>
              <tbody>{reauditCandidates.map((r) => <ReauditCandidateRow key={r.auditId} r={r} />)}</tbody>
            </table>
          </div>
        )}
      </div>

      <div style={card}>
        <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 12px' }}>Re-audit queue</h2>
        {reauditQueue === null ? (
          <p style={{ fontSize: '13px', color: 'var(--alert)' }}>Could not load the queue right now — reload to try again.</p>
        ) : reauditQueue.length === 0 ? (
          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Nothing assigned yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Agent</th><th style={th}>Assigned</th><th style={th}>Status</th><th style={th}>Deviation</th><th style={th}></th></tr></thead>
              <tbody>{reauditQueue.map((r) => <ReauditQueueRow key={r.assignmentId} r={r} />)}</tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}

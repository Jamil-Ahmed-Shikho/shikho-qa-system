import { AssignedReviewRequestsSection } from '@/components/dashboard/AssignedReviewRequestsSection'
import { BriefingsSection } from '@/components/dashboard/BriefingsSection'
import { PendingReauditsSection } from '@/components/dashboard/PendingReauditsSection'
import { getAuthUser } from '@/lib/auth/auth.service'
import { CalibrationSection } from '@/components/dashboard/CalibrationSection'
import { NavCard } from '@/components/dashboard/NavCard'
import { QueueSection } from '@/components/dashboard/QueueSection'
import { canManageQuizzes } from '@/lib/quiz/quiz.service'
import { canManageCampaigns } from '@/lib/campaigns/campaigns.service'

export default async function AuditorDashboardPage({ searchParams }: { searchParams: Promise<{ view?: string; team?: string; vintage?: string }> }) {
  const user = await getAuthUser()
  const sp = await searchParams
  // A QA Auditor defaults to their own portfolio; a QA Manager / Super Admin has no assigned portfolio, so defaults to everyone.
  const view = sp.view === 'mine' || sp.view === 'team' ? sp.view : user?.role === 'qa_auditor' ? 'mine' : 'team'
  // A QA Auditor sees their own schedule; a QA Manager / Admin opening this page sees everyone's.
  const audience = user?.role === 'qa_auditor' ? 'auditor' : 'org'
  // Daily Quizzes (schema_141): only people given the per-user switch (or an admin) see the card.
  const showQuizzes = await canManageQuizzes().catch(() => false)
  // Special Checks (schema_159): same shape — only people given can_manage_campaigns (or an admin) see the card.
  const showCampaignManager = await canManageCampaigns().catch(() => false)
  return (
    <div>
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Sales Coach Dashboard</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 24px' }}>
        Your audit queue, targets, and tools.
      </p>

      <QueueSection view={view} base="/dashboard/auditor" team={sp.team} vintage={sp.vintage} />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', marginTop: '24px' }}>
        <NavCard href="/library" title="Call Library" description="Good parts of recent calls, and which parameters need more clips." />
        {showQuizzes && <NavCard href="/quizzes" title="Daily Quizzes" description="Question bank, quiz schedule and who takes them." />}
        {showCampaignManager && <NavCard href="/admin/campaigns" title="Manage Special Checks" description="Create, edit and archive Special Checks and their options." />}
        <NavCard
          href="/calibration"
          title="Calibration sessions"
          description="Schedule a calibration session, or see the ones you are invited to."
        />
        <NavCard
          href="/audits"
          title="Audit a Call"
          description="Look up a lead's call history and start an audit."
        />
        <NavCard
          href="/reports/campaigns"
          title="Special Check Report"
          description="How agents answered a Special Check, over submitted audits — company-wide, not just your own."
        />
        <NavCard
          href="/reports/repeat-mistakes"
          title="Repeat-Mistake Report"
          description="Agents whose audits show the same rubric parameter failing repeatedly — company-wide, not just your own."
        />
        <NavCard
          href="/reports/course-sales"
          title="Course-wise Sales Report"
          description="Which courses are selling, by purchase type and team — your own agents, or everyone."
        />
        <NavCard
          href="/reports/qa-auditor-ranking"
          title="Sales Coach's Impact Report"
          description="Your own weighted Impact Score — audit, coaching, sales growth, vintage revenue targets, Red/Yellow and Zero-Seller recovery — or everyone's."
        />
        <NavCard
          href="/reports/qa-team-progress"
          title="This Week's QA Progress"
          description="Audit/coaching progress, channel-wise targets, and the OJT pipeline — My view / Team view."
        />
        <NavCard
          href="/reports/impact-score-portal"
          title="Impact Score Portal"
          description="Just the current parameters, this period's score, and the weekly/monthly payout — Sales Coach, Sales Recruitment & Training, Deputy Manager."
        />
        <NavCard
          href="/reports/qa-status-overview"
          title="RYG, PIP, Zero-Seller & Fatal Overview"
          description="Who's Red/Yellow/Green, zero-seller streaks, current PIP progress, and critical-fatal audits — My view / Team view."
        />
        <NavCard
          href="/reports/qa-impact"
          title="Coaching Impact & Revenue Growth"
          description="Score before vs. after coaching sessions, and revenue growth by channel — My view / Team view."
        />
        <NavCard
          href="/reports/qa-oversight"
          title="Review Request & Calibration Oversight"
          description="What's stuck, Team Lead/auditor outcomes, and calibration consistency — My view / Team view."
        />
        <NavCard
          href="/reports/quiz-day"
          title="Quiz by Day"
          description="Who attended, who was absent and each score on a chosen date."
        />
        <NavCard
          href="/reports/quiz-agents"
          title="Quiz by Agent"
          description="Each agent's quiz scores and the questions they got wrong."
        />
        <NavCard
          href="/reports/quiz-trend"
          title="Quiz Trend"
          description="Day-by-day quiz scores and attendance, with a raw data download."
        />
        <NavCard
          href="/reports/qa-rubric-trends"
          title="Rubric Fail Trends"
          description="Which rubric parameters fail most often, and whether each is getting better or worse — My view / Team view."
        />
        <NavCard
          href="/reports/call-duration"
          title="Call Duration Audit Coverage"
          description="Are audited calls spread across short and long calls, or clustered on quick ones? — My view / Team view."
        />
        <NavCard
          href="/reports/contact-stage"
          title="Contact Stage Audit Coverage"
          description="Which lead stages audited calls are at, at the time of the call — My view / Team view."
        />
        <NavCard
          href="/reports/evaluation-tracking"
          title="Evaluation Email Tracking"
          description="Has each agent clicked through to their result email, or is it still unseen? — My view / Team view."
        />
        <NavCard
          href="/reports/portal-usage"
          title="Portal Usage"
          description="Who's actually signing in and using the portal, grouped by Team Lead — My view / Team view."
        />
        <NavCard
          href="/reports/audit-export"
          title="Raw Audit Data Export"
          description="Download submitted audits — scores, feedback and call details — as an Excel file, by period."
        />
        <NavCard
          href="/pip"
          title="PIP training"
          description="Agents on a performance improvement plan and their training sessions."
        />
      </div>

      <AssignedReviewRequestsSection />
      <PendingReauditsSection />

      <CalibrationSection />
      <BriefingsSection audience={audience} />
    </div>
  )
}

import { AdminLiveSnapshot } from '@/components/dashboard/admin/AdminLiveSnapshot'
import { DashboardSection } from '@/components/dashboard/DashboardSection'
import { NavCard } from '@/components/dashboard/NavCard'

// ============================================================
// SHIKHO QA SYSTEM — Executive Dashboard (schema_157, 2026-12-20).
// A view-only hub for Sales Excellence leadership / COO-level visibility.
// Deliberately NOT a trimmed copy of the Admin dashboard: every card here
// points at a report screen, never at a rubric/policy/target/user-management
// screen. AdminLiveSnapshot is reused as-is (same Team-View loaders already
// proven on /reports/*) — it has no role gate of its own, and every table/
// function it reads now also allows 'executive' (schema_157), so the exact
// same live numbers an Admin sees render here unchanged.
// ============================================================

export default function ExecutiveDashboardPage() {
  return (
    <div>
      <h1 style={{ fontSize: '22px', fontWeight: 600, margin: '0 0 4px' }}>Executive Dashboard</h1>
      <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: '0 0 24px' }}>
        Company-wide visibility across Sales Excellence — view only.
      </p>

      <AdminLiveSnapshot />

      <DashboardSection title="Performance Dashboards" icon="ti-sitemap" description="Every manager's and team lead's chain, not just one.">
        <NavCard href="/dashboard/manager" icon="ti-sitemap" title="Manager Dashboards" />
        <NavCard href="/reports/qa-auditor-ranking" icon="ti-trophy" title="Auditor / Sales Coach Ranking" />
        <NavCard href="/reports/qa-team-progress" icon="ti-chart-bar" title="QA Team Progress" />
        <NavCard href="/reports/qa-status-overview" icon="ti-shield-check" title="RYG, PIP, Zero-Seller & Fatal Overview" />
      </DashboardSection>

      <DashboardSection title="Reports, Analysis & TNI" icon="ti-chart-bar" description="Deeper dives and training-needs patterns.">
        <NavCard href="/reports/course-sales" icon="ti-school" title="Course-wise Sales Report" />
        <NavCard href="/reports/repeat-mistakes" icon="ti-repeat" title="Repeat-Mistake Report" />
        <NavCard href="/reports/quiz-day" icon="ti-calendar" title="Quiz by Day" />
        <NavCard href="/reports/quiz-agents" icon="ti-users" title="Quiz by Agent" />
        <NavCard href="/reports/quiz-trend" icon="ti-chart-line" title="Quiz Trend" />
        <NavCard href="/reports/qa-rubric-trends" icon="ti-chart-line" title="Rubric Fail Trends" />
        <NavCard href="/reports/call-duration" icon="ti-clock" title="Call Duration Audit Coverage" />
        <NavCard href="/reports/contact-stage" icon="ti-route" title="Contact Stage Audit Coverage" />
        <NavCard href="/reports/campaigns" icon="ti-chart-pie" title="Special Check Report" />
        <NavCard href="/reports/qa-impact" icon="ti-trending-up" title="Coaching Impact & Revenue Growth" />
        <NavCard href="/reports/impact-score-portal" icon="ti-cash" title="Impact Score Portal" />
        <NavCard href="/reports/qa-oversight" icon="ti-scale" title="Review Request & Calibration Oversight" />
        <NavCard href="/reports/audit-export" icon="ti-file-spreadsheet" title="Raw Audit Data Export" />
      </DashboardSection>

      <DashboardSection title="Monitoring" icon="ti-activity" description="How things stand right now." muted>
        <NavCard href="/reports/evaluation-tracking" icon="ti-mail-opened" title="Evaluation Email Tracking" />
        <NavCard href="/reports/portal-usage" icon="ti-device-analytics" title="Portal Usage" />
        <NavCard href="/library/reports" icon="ti-headphones" title="Call Library Reports" />
        <NavCard href="/leaderboard" icon="ti-medal" title="Leaderboards" />
      </DashboardSection>
    </div>
  )
}

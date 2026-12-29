import { RefreshWhenOpen } from '@/components/quiz/RefreshWhenOpen'
import Link from 'next/link'
import type { AgentDashboard, RygStatus } from '@/lib/agents/agent-dashboard.service'
import type { AgentQuizSummary, CoachingSummary } from '@/lib/agents/agent-home.service'
import { formatDhakaDateTime } from '@/lib/dates/format'
import type { MyQuiz } from '@/lib/quiz/types'
import { BarChart, type Bar } from './home/BarChart'
import { FocusAreas } from './home/FocusAreas'
import { HomeTabs } from './home/HomeTabs'
import { Top5, type TopRow } from './home/Top5'

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(iso))

const RYG_META: Record<RygStatus, { label: string; color: string; bg: string }> = {
  green: { label: 'Green — on track', color: '#0F1322', bg: 'linear-gradient(135deg, #4ADE95, #2E9E5B)' },
  yellow: { label: 'Yellow — keep an eye on it', color: '#0F1322', bg: 'linear-gradient(135deg, #FBC94B, var(--highlight))' },
  red: { label: 'Red — needs attention', color: '#FFFFFF', bg: 'linear-gradient(135deg, #FF7A8F, var(--alert))' },
  unrated: { label: 'Not yet rated', color: 'var(--text-secondary)', bg: 'var(--surface-1)' },
}

const card: React.CSSProperties = { background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '18px 20px' }

/** Extra frontline-home data, each part null when it could not be loaded. */
export interface AgentHomeExtras {
  showLibrary: boolean
  coachPicks: number
  quiz: AgentQuizSummary | null
  monthRevenueUsd: number | null
  coaching: CoachingSummary | null
  liveQuiz: MyQuiz | null
  quizBoard: TopRow[]
  qualityBoard: TopRow[]
  nowIso: string
}

export function AgentDashboardView({ data, extras }: { data: AgentDashboard; extras: AgentHomeExtras }) {
  const { ryg, thisWeek, lastWeek, mtdAvgScore, scoreTrend, topFailedParameters, recentCriticalFail, revenue, revenueFailed, openReviewRequest, auditsInWindow } = data
  const { quiz, monthRevenueUsd, coaching, liveQuiz, quizBoard, qualityBoard, nowIso } = extras
  const rygMeta = RYG_META[ryg.status]
  const heroScore = mtdAvgScore ?? ryg.avgAuditScore ?? thisWeek.avgScore ?? lastWeek.avgScore
  const usd = (v: number | null | undefined) => (v === null || v === undefined ? 'Not available yet' : `$${v.toFixed(2)}`)

  const auditBars: Bar[] = scoreTrend.slice(-8).map((t) => ({
    key: t.auditId, label: shortDate(t.submittedAt), value: Math.round(t.scorePercent), href: `/my-audits/${t.auditId}`,
    color: t.criticalFail || t.passed === false ? 'var(--alert)' : t.scorePercent >= 85 ? 'var(--status-green)' : 'var(--highlight)',
  }))
  const quizBars: Bar[] = quiz ? [...quiz.history.slice(0, 8)].reverse().map((q) => ({
    key: q.quizId, label: shortDate(q.windowStart), value: q.state === 'done' ? Math.round(q.scorePercent ?? 0) : null,
    color: q.state === 'missed' ? 'var(--alert)' : (q.scorePercent ?? 0) >= 75 ? 'var(--status-green)' : 'var(--highlight)',
    href: q.attemptId ? `/my-quizzes/${q.attemptId}` : undefined,
  })) : []

  const qualityPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {auditBars.length > 0 && (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <SectionTitle>Your last {auditBars.length} audits</SectionTitle>
            <TrendBadge trend={scoreTrend.slice(-8)} />
          </div>
          {auditBars.length > 1 ? <BarChart bars={auditBars} legend="Green passed well · Yellow just passed · Red failed" /> : (
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '10px 0 0' }}>Score: <b style={{ color: 'var(--text-primary)' }}>{auditBars[0].value}%</b> on {auditBars[0].label}. One more audit and your trend will show here.</p>
          )}
        </div>
      )}
      {topFailedParameters.length > 0 && (
        <div style={card}>
          <SectionTitle>What to work on · last 90 days</SectionTitle>
          <FocusAreas items={topFailedParameters} auditsInWindow={auditsInWindow} />
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
        <div style={card}>
          <SectionTitle>Recent audits</SectionTitle>
          {scoreTrend.length === 0 && <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>No audits yet.</p>}
          {[...scoreTrend].reverse().slice(0, 5).map((t) => (
            <Link key={t.auditId} href={`/my-audits/${t.auditId}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderTop: '1px solid var(--border)', textDecoration: 'none', color: 'inherit' }}>
              <span style={{ flex: 1, fontSize: '13.5px' }}>{shortDate(t.submittedAt)}{t.auditorName ? ` · ${t.auditorName}` : ''}</span>
              <Pill ok={t.passed === true && !t.criticalFail}>{t.criticalFail ? 'Fatal' : t.passed ? 'Pass' : 'Fail'}</Pill>
              <b style={{ fontSize: '13.5px' }}>{Math.round(t.scorePercent)}%</b>
            </Link>
          ))}
          <SeeAll href="/my-audits">See all audits</SeeAll>
        </div>
        <div style={card}>
          <Top5 title="Top 5 · call quality" rows={qualityBoard} href="/leaderboard/quality" linkLabel="See the full top 10" empty="Get 2 audited calls in a week to be ranked." />
        </div>
      </div>
    </div>
  )

  const quizzesPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {quiz === null ? (
        <div style={{ ...card, fontSize: '13.5px', color: 'var(--text-muted)' }}>Your quiz details could not be loaded right now. This does not mean there are none.</div>
      ) : (
        <>
          <div style={card}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <SectionTitle>Your last {quizBars.length || ''} quizzes</SectionTitle>
              {quiz.badge && <span style={{ fontSize: '12px', fontWeight: 600, padding: '4px 12px', borderRadius: 'var(--radius-pill)', background: 'var(--brand-light)', color: 'var(--brand)' }}>Badge: {quiz.badge.label}</span>}
            </div>
            {quizBars.length === 0 ? <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '8px 0 0' }}>No quizzes yet. Your results will show here after your first one.</p>
              : <BarChart bars={quizBars} legend="Green 75 and above · Yellow below 75 · Red missed (counts as 0)" />}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
            <div style={card}>
              <SectionTitle>Recent quizzes</SectionTitle>
              {quiz.history.length === 0 && <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Nothing yet.</p>}
              {quiz.history.slice(0, 3).map((q) => (
                <div key={q.quizId} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13.5px', overflowWrap: 'anywhere' }}>{shortDate(q.windowStart)} · {q.title}</div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{q.state === 'done' ? (q.timeSeconds !== null ? `Finished in ${Math.floor(q.timeSeconds / 60)}m ${String(q.timeSeconds % 60).padStart(2, '0')}s` : 'Attended') : 'Not attended'}</div>
                  </div>
                  {q.state === 'done' ? (
                    <>
                      <b style={{ fontSize: '13.5px' }}>{q.scorePercent}%</b>
                      {q.attemptId && <Link href={`/my-quizzes/${q.attemptId}`} style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--brand)', textDecoration: 'none' }}>{q.reviewAvailable ? 'Answers' : 'Details'}</Link>}
                    </>
                  ) : <Pill ok={false}>Missed</Pill>}
                </div>
              ))}
              <SeeAll href="/my-quizzes">See all quizzes</SeeAll>
            </div>
            <div style={card}>
              <Top5 title="Top 5 · quiz · this week" rows={quizBoard} href="/leaderboard?period=week" linkLabel="See the full top 10" empty="Take a quiz to get on the board." />
            </div>
          </div>
        </>
      )}
    </div>
  )

  const closesIn = liveQuiz ? Math.max(1, Math.ceil((new Date(liveQuiz.window_end).getTime() - new Date(nowIso).getTime()) / 60000)) : 0

  // The top strip: an open quiz first (it is timed), then coaching booked for today, then the next quiz.
  const dhakaDay = (d: string) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  const todaySession = coaching?.next && dhakaDay(coaching.next.scheduledAt) === dhakaDay(nowIso) ? coaching.next : null
  const openQuiz = liveQuiz && liveQuiz.state !== 'upcoming' ? liveQuiz : null
  const nextQuiz = liveQuiz?.state === 'upcoming' ? liveQuiz : null
  const coachingToday = todaySession && (
    <div style={{ ...card, border: '1.5px solid var(--highlight)' }}>
      <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>COACHING TODAY</div>
      <div style={{ fontSize: '16px', fontWeight: 600 }}>{new Date(todaySession.scheduledAt).toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' }).toLowerCase()} with {todaySession.withName ?? 'the QA team'}</div>
      <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>15 minutes</div>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ borderRadius: 'var(--radius-lg)', padding: '26px 24px', color: 'white', background: 'linear-gradient(135deg, var(--brand) 0%, #4A3A9E 55%, var(--accent) 130%)', display: 'flex', flexWrap: 'wrap', gap: '20px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <p style={{ margin: '0 0 4px', fontSize: '12px', opacity: 0.85, fontWeight: 500, letterSpacing: '0.02em' }}>MY PERFORMANCE</p>
          <h1 style={{ margin: '0 0 12px', fontSize: '26px', fontWeight: 600, fontFamily: 'var(--font-display)' }}>Hi, {data.agentName.split(' ')[0]}</h1>
          <span style={{ display: 'inline-flex', fontSize: '13px', fontWeight: 600, padding: '6px 14px', borderRadius: 'var(--radius-pill)', background: rygMeta.bg, color: rygMeta.color }}>{rygMeta.label}</span>
        </div>
        {heroScore !== null && (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '46px', fontWeight: 700, fontFamily: 'var(--font-display)', lineHeight: 1 }}>{heroScore}%</div>
            <div style={{ fontSize: '12px', opacity: 0.85, marginTop: '4px' }}>{mtdAvgScore !== null ? 'Average quality score this month' : 'Average quality score'}</div>
          </div>
        )}
      </div>

      {recentCriticalFail && (
        <Banner href={`/my-audits/${recentCriticalFail.auditId}`} tone="alert">A serious issue was flagged on your audit from {formatDhakaDateTime(recentCriticalFail.submittedAt)}. Open it to see the details →</Banner>
      )}
      {openReviewRequest && (
        <Banner href={`/my-audits/${openReviewRequest.auditId}`} tone="brand">Your Review Request is {openReviewRequest.status === 'with_team_lead' ? 'with your Team Lead' : 'with the Deputy Manager'} →</Banner>
      )}

      {openQuiz && (
        <div style={{ ...card, border: '1.5px solid var(--accent)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent)' }}>DO THIS NOW</div>
            <div style={{ fontSize: '16px', fontWeight: 600 }}>{openQuiz.title}</div>
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>{openQuiz.question_count} questions · {Math.round(openQuiz.duration_seconds / 60)} minutes · closes in {closesIn} minute{closesIn === 1 ? '' : 's'}</div>
          </div>
          <Link href={`/my-quizzes/quiz/${openQuiz.quiz_id}`} style={{ padding: '10px 24px', borderRadius: 'var(--radius-pill)', background: 'var(--accent)', color: 'white', fontSize: '14px', fontWeight: 600, textDecoration: 'none' }}>
            {openQuiz.state === 'in_progress' ? 'Continue the quiz' : 'Take the quiz'}
          </Link>
        </div>
      )}
      {coachingToday}
      {nextQuiz && (
        <div style={{ ...card, border: '1.5px solid var(--brand)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <RefreshWhenOpen opensAt={nextQuiz.window_start} nowIso={nowIso} />
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--brand)' }}>YOUR NEXT QUIZ</div>
            <div style={{ fontSize: '16px', fontWeight: 600 }}>{nextQuiz.title}</div>
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>Opens {formatDhakaDateTime(nextQuiz.window_start)} · {nextQuiz.question_count} questions · {Math.round(nextQuiz.duration_seconds / 60)} minutes</div>
          </div>
          <Link href={`/my-quizzes/quiz/${nextQuiz.quiz_id}`} style={{ padding: '10px 24px', borderRadius: 'var(--radius-pill)', background: 'var(--brand)', color: 'white', fontSize: '14px', fontWeight: 600, textDecoration: 'none' }}>
            View quiz
          </Link>
        </div>
      )}
      {!openQuiz && !nextQuiz && !todaySession && coaching !== null && (
        <div style={{ ...card, display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--status-green)', background: 'var(--status-green-light)', border: 'none', fontSize: '14px', fontWeight: 600 }}>
          <span aria-hidden>✓</span> You&apos;re all caught up
        </div>
      )}

      {extras.showLibrary && (
      <Link href="/library" style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', textDecoration: 'none', color: 'inherit' }}>
        <span>
          <span style={{ display: 'block', fontSize: '15px', fontWeight: 600 }}>Call Library</span>
          <span style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-muted)' }}>{extras.coachPicks > 0 ? `${extras.coachPicks} clip${extras.coachPicks === 1 ? '' : 's'} from your coach to listen to` : 'Listen to good parts of recent calls'}</span>
        </span>
        <span style={{ color: 'var(--brand)', fontWeight: 600, fontSize: '13px', whiteSpace: 'nowrap' }}>Open →</span>
      </Link>
      )}

      <Group title="Your quality score">
        <StatTile label="This sales week" value={thisWeek.audits === 0 ? '—' : `${thisWeek.avgScore ?? '—'}%`} sub={`${thisWeek.audits} audit${thisWeek.audits === 1 ? '' : 's'} · ${thisWeek.passed} passed`} accent="var(--brand)" />
        <StatTile label="Last sales week" value={lastWeek.audits === 0 ? '—' : `${lastWeek.avgScore ?? '—'}%`} sub={`${lastWeek.audits} audit${lastWeek.audits === 1 ? '' : 's'} · ${lastWeek.passed} passed`} accent="var(--brand)" />
        <StatTile label="This month so far" value={mtdAvgScore === null ? '—' : `${mtdAvgScore}%`} sub="Average of all audits" accent="var(--brand)" />
      </Group>

      <Group title="Your quiz score">
        {quiz === null ? <p style={{ gridColumn: '1 / -1', fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Could not be loaded right now — this does not mean it&apos;s zero.</p> : (
          <>
            <StatTile label="This sales week" value={quiz.thisWeek.avg === null ? '—' : `${quiz.thisWeek.avg}%`} sub={quizSub(quiz.thisWeek)} accent="var(--accent)" />
            <StatTile label="Last sales week" value={quiz.lastWeek.avg === null ? '—' : `${quiz.lastWeek.avg}%`} sub={quizSub(quiz.lastWeek)} accent="var(--accent)" />
            <StatTile label="This month so far" value={quiz.month.avg === null ? '—' : `${quiz.month.avg}%`} sub={quizSub(quiz.month)} accent="var(--accent)" />
          </>
        )}
      </Group>

      <Group title="Your revenue">
        {revenueFailed ? <p style={{ gridColumn: '1 / -1', fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Could not be loaded right now — this does not mean it&apos;s zero.</p> : (
          <>
            <StatTile label="This sales week" value={usd(revenue?.currentWeek.totalUsd ?? 0)} sub="Still counting" accent="var(--highlight)" />
            <StatTile label="Last sales week" value={usd(revenue?.lastWeek.totalUsd)} sub="US dollars" accent="var(--highlight)" />
            <StatTile label="This month so far" value={monthRevenueUsd === null ? 'Not available' : usd(monthRevenueUsd)} sub="US dollars" accent="var(--highlight)" />
          </>
        )}
      </Group>

      <div>
        <GroupTitle>Your coaching</GroupTitle>
        {coaching === null ? <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Could not be loaded right now.</p> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            <div style={card}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Next session</div>
              {coaching.next ? (
                <><div style={{ fontWeight: 600, margin: '3px 0' }}>{formatDhakaDateTime(coaching.next.scheduledAt)}</div><div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>With {coaching.next.withName ?? 'the QA team'} · 15 minutes</div></>
              ) : <div style={{ fontSize: '13.5px', margin: '4px 0', color: 'var(--text-secondary)' }}>Nothing scheduled right now.</div>}
            </div>
            <div style={card}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Last session{coaching.last ? ` · ${shortDate(coaching.last.scheduledAt)}` : ''}</div>
              {coaching.last ? (
                <>
                  <div style={{ margin: '4px 0' }}><Pill ok={coaching.last.attended !== false}>{coaching.last.attended === false ? 'Not attended' : 'Attended'}</Pill></div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    {coaching.last.focus.length > 0 ? `Focus: ${coaching.last.focus.slice(0, 2).join(', ')}. ` : 'No failed items on that audit. '}
                    <Link href={`/my-audits/${coaching.last.auditId}`} style={{ color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>See what was discussed →</Link>
                  </div>
                </>
              ) : <div style={{ fontSize: '13.5px', margin: '4px 0', color: 'var(--text-secondary)' }}>No sessions yet.</div>}
            </div>
          </div>
        )}
      </div>

      <HomeTabs quality={qualityPanel} quizzes={quizzesPanel} />
    </div>
  )
}

function quizSub(b: { attended: number; total: number }) {
  return b.total === 0 ? 'No quizzes yet' : `${b.attended} of ${b.total} quiz${b.total === 1 ? '' : 'zes'} attended`
}

function GroupTitle({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent)', textTransform: 'uppercase', margin: '0 0 8px' }}>{children}</h2>
}
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <GroupTitle>{title}</GroupTitle>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>{children}</div>
    </div>
  )
}
function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 8px', fontFamily: 'var(--font-display)' }}>{children}</h2>
}
function SeeAll({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} style={{ display: 'inline-block', marginTop: '8px', fontSize: '13px', fontWeight: 600, color: 'var(--brand)', textDecoration: 'none' }}>{children} →</Link>
}
function Pill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span style={{ fontSize: '11.5px', fontWeight: 600, padding: '3px 10px', borderRadius: 'var(--radius-pill)', background: ok ? 'var(--status-green-light)' : 'var(--alert-light)', color: ok ? 'var(--status-green)' : 'var(--alert)' }}>{children}</span>
}
function Banner({ href, tone, children }: { href: string; tone: 'alert' | 'brand'; children: React.ReactNode }) {
  const c = tone === 'alert' ? 'var(--alert)' : 'var(--brand)'
  return (
    <Link href={href} style={{ textDecoration: 'none' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px', borderRadius: 'var(--radius-md)', background: tone === 'alert' ? 'var(--alert-light)' : 'var(--brand-light)', border: `1px solid ${c}` }}>
        <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: c, flexShrink: 0 }} />
        <span style={{ fontSize: '13.5px', color: c, fontWeight: 500 }}>{children}</span>
      </div>
    </Link>
  )
}

function StatTile({ label, value, sub, accent }: { label: string; value: string; sub: string; accent: string }) {
  return (
    <div style={{ ...card, padding: '12px 12px', position: 'relative', minWidth: 0, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '4px', background: accent }} />
      <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-muted)', margin: '4px 0 6px' }}>{label}</div>
      <div style={{ fontSize: '20px', fontWeight: 700, fontFamily: 'var(--font-display)', marginBottom: '2px', overflowWrap: 'anywhere' }}>{value}</div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{sub}</div>
    </div>
  )
}

function TrendBadge({ trend }: { trend: { scorePercent: number }[] }) {
  if (trend.length < 2) return null
  const delta = trend[trend.length - 1].scorePercent - trend[0].scorePercent
  const meta = delta > 2
    ? { label: 'Trending up', icon: '▲', color: 'var(--status-green)', bg: 'var(--status-green-light)' }
    : delta < -2
      ? { label: 'Trending down', icon: '▼', color: 'var(--alert)', bg: 'var(--alert-light)' }
      : { label: 'Holding steady', icon: '–', color: 'var(--text-muted)', bg: 'var(--surface-1)' }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, padding: '4px 10px', borderRadius: 'var(--radius-pill)', color: meta.color, background: meta.bg }}>
      <span aria-hidden>{meta.icon}</span>{meta.label}
    </span>
  )
}

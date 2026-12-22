// ============================================================
// SHIKHO QA SYSTEM — Middleware
// Runs on every request — protects routes, refreshes sessions, RBAC
// ============================================================

import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import type { NextFetchEvent, NextRequest } from 'next/server'

// Portal usage tracking (schema_109, 2026-11-04) — "was this person active at all today", not
// per-page-view logging (Jamil's own explicit cost constraint). This cookie is the whole reason the
// added cost stays negligible: once set for today, every OTHER request this same day skips the
// database entirely (a plain string compare, no DB round trip) — the write happens at most once per
// person per calendar day, via context.waitUntil() so it never delays the response the user is
// waiting on either.
const ACTIVITY_COOKIE = 'qa_activity_date'
function dhakaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) // 'YYYY-MM-DD'
}

const PUBLIC_ROUTES = [
  '/auth/login',
  '/auth/reset-password',
  '/auth/forgot-password',
  '/api/health',
]

// Routes only accessible by specific roles
const ROLE_ROUTES: Record<string, string[]> = {
  '/dashboard/admin': ['super_admin', 'qa_manager'],
  '/dashboard/auditor': ['super_admin', 'qa_manager', 'qa_auditor'],
  // Executive (schema_157, 2026-12-20) — a view-only leadership role with the same
  // company-wide report access as Deputy Manager, but no admin/write screens anywhere.
  // Its own home page; also let in below wherever a report-only screen already exists.
  '/dashboard/executive': ['super_admin', 'qa_manager', 'executive'],
  '/dashboard/manager': ['super_admin', 'qa_manager', 'manager', 'executive'],
  '/dashboard/team': ['super_admin', 'qa_manager', 'team_lead', 'executive'],
  '/dashboard/agent': ['super_admin', 'qa_manager', 'team_lead', 'agent'],
  // Special Checks (schema_159): a named Sales Coach can be given can_manage_campaigns,
  // extending this one admin area to them (checked for real in campaigns/actions.ts and
  // RLS) — same "let the role through the route gate, then check the real flag" shape
  // as /quizzes below. Listed before the broader /admin entry so it matches first.
  '/admin/campaigns': ['super_admin', 'qa_manager', 'qa_auditor'],
  '/admin': ['super_admin', 'qa_manager'],
  '/audits': ['super_admin', 'qa_manager', 'qa_auditor', 'team_lead'],
  // Campaign Report (§4 Part B3) — outside /admin because a Manager, who
  // can't reach /admin/*, still needs their own chain's report. A QA
  // Auditor gets it unrestricted (not scoped to quality_auditor_id); a
  // Team Lead gets it scoped to their own team — both confirmed as
  // corrections after the first build of this step. Executive gets every
  // report here unrestricted too (schema_157) — every page under /reports
  // is already read-only (any edit controls are separately role-gated
  // inside the page itself), so the route-level grant is safe as-is.
  '/reports': ['super_admin', 'qa_manager', 'qa_auditor', 'manager', 'team_lead', 'executive'],
  // PIPs (§6.4): the approved-or-later PIPs within each role's own scope (the database
  // scopes the rows: Team Lead = own team, Manager = own chain, QA = all). Managing the
  // cycles/candidates is under /admin (Super Admin / QA Manager only).
  // Calibration sessions (§5): QA staff schedule; a Team Lead sees only sessions they were invited to (RLS scopes the rows).
  '/calibration': ['super_admin', 'qa_manager', 'qa_auditor', 'team_lead'],
  '/pip': ['super_admin', 'qa_manager', 'qa_auditor', 'manager', 'team_lead'],
  // An agent's own submitted audits + the place to dispute one (Step 5). Agents only: the page
  // is written for them (it hides QA-internal detail), and RLS limits it to their own audits anyway.
  '/my-audits': ['agent'],
  // Daily Quizzes (schema_141). Agents take them; managing them is gated in /quizzes/layout.tsx
  // (Super Admin / Deputy Manager, plus anyone with the per-user can_manage_quizzes switch — hence
  // qa_auditor is let through the route, then checked for real by the layout and RLS).
  '/my-quizzes': ['agent'],
  '/quizzes': ['super_admin', 'qa_manager', 'qa_auditor'],
  // Quiz leaderboard (schema_142): everyone signed in may look — it is a company-wide board by design.
  '/leaderboard': ['super_admin', 'qa_manager', 'qa_auditor', 'manager', 'team_lead', 'agent', 'executive'],
  // Call Library (schema_154): everyone signed in listens; adding and the coverage view are
  // limited to coaches and admins by the pages and actions themselves. Executive is let in for
  // /library/reports (view-only); it has no clips to listen to and no reason to add one.
  '/library': ['super_admin', 'qa_manager', 'qa_auditor', 'manager', 'team_lead', 'agent', 'executive'],
}

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl

  // Cron routes authenticate via CRON_SECRET inside the handler — no
  // Supabase session exists when Vercel Cron calls them.
  if (pathname.startsWith('/api/cron/')) {
    return NextResponse.next()
  }

  // Evaluation-email click tracking (schema_092, 2026-10-12) — reached from the email's
  // "I've seen this" button or its portal link (renamed 2026-10-14), which an agent clicks
  // from their inbox, very possibly with no
  // active portal session (many agents have no login activated at all, §2). The route verifies
  // its own signed token and never exposes anything sensitive, so it must not force a login wall
  // before the click is even recorded — that would silently break tracking for exactly the agents
  // least likely to already be signed in.
  if (/^\/api\/audits\/[0-9a-f-]+\/view$/i.test(pathname)) {
    return NextResponse.next()
  }

  if (PUBLIC_ROUTES.some((route) => pathname.startsWith(route))) {
    return NextResponse.next()
  }

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next()
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  function redirectTo(url: URL) {
    const redirectResponse = NextResponse.redirect(url)
    response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie))
    return redirectResponse
  }

  // getClaims() checks the sign-in token's signature here (the project signs with ES256), so no call
  // to the Auth server per request. getUser() did one every time and timed out during a live quiz
  // (504, 19 Dec 2026). An expired token is still refreshed. Deactivation is enforced by users.is_active.
  const { data: claimsData } = await supabase.auth.getClaims()
  const user = claimsData?.claims ? { id: claimsData.claims.sub } : null

  if (!user) {
    const loginUrl = new URL('/auth/login', request.url)
    loginUrl.searchParams.set('redirect', pathname)
    return redirectTo(loginUrl)
  }

  // API routes get their real JSON response, never an HTML redirect —
  // they enforce their own auth/role checks inside the handler. The
  // /auth/* tree is exempt from the forced-password-change redirect so
  // it can't loop against the change-password page itself.
  if (pathname.startsWith('/api/')) return response

  const { data: profile } = await supabase
    .from('users')
    .select('role, must_change_password')
    .eq('auth_id', user.id)
    .single()

  // Portal usage tracking (schema_109) — only reaches the database the FIRST genuine page request
  // of the day for this person; every later one this same day short-circuits on the cookie alone.
  // The cookie value carries the auth user id, not just the date — a bare date would wrongly
  // suppress recording for a SECOND person who signs in on the same browser the same day (a stale
  // "already recorded today" cookie left over from whoever used this browser before them).
  const today = dhakaToday()
  const activityMarker = `${today}:${user.id}`
  if (request.cookies.get(ACTIVITY_COOKIE)?.value !== activityMarker) {
    event.waitUntil(Promise.resolve(supabase.rpc('record_user_activity')).then(() => undefined, () => undefined))
    response.cookies.set(ACTIVITY_COOKIE, activityMarker, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 2 })
  }

  // Accounts created by an admin start with an emailed temporary
  // password — make the user replace it before doing anything else.
  if (profile?.must_change_password && !pathname.startsWith('/auth/')) {
    return redirectTo(new URL('/auth/change-password', request.url))
  }

  // A specific-audit link from the audit-submitted email (`/my-audits/{id}`) goes to the agent AND,
  // cc'd on the exact same email, their Team Leader (§4) — but /my-audits is agent-only, so without
  // this a Team Lead clicking "View full result" was bounced straight to their own dashboard home,
  // losing which audit the email was even about (Jamil, 2026-10-11). Send a non-agent viewer who
  // CAN read audits straight to the QA/TL-facing equivalent for the same audit id instead.
  const myAuditDetailMatch = pathname.match(/^\/my-audits\/([0-9a-f-]{36})\/?$/i)
  if (myAuditDetailMatch) {
    const role = profile?.role as string | undefined
    if (role && role !== 'agent' && ROLE_ROUTES['/audits'].includes(role)) {
      return redirectTo(new URL(`/audits/${myAuditDetailMatch[1]}`, request.url))
    }
  }

  const matchedRoute = Object.keys(ROLE_ROUTES).find((route) => pathname.startsWith(route))

  if (matchedRoute) {
    const role = profile?.role as string | undefined

    if (!role || !ROLE_ROUTES[matchedRoute].includes(role)) {
      return redirectTo(new URL('/dashboard', request.url))
    }
  }

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}

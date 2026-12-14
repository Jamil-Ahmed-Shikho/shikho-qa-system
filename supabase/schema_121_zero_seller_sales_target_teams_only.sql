-- ============================================================
-- SHIKHO QA SYSTEM — Zero-Seller: only teams with a real revenue
-- target are eligible at all (2026-11-29)
-- ============================================================
-- Found while designing the Deputy Manager's scorecard: CX Non-Voice
-- agents were showing up with zero-seller streaks as long as 32 weeks
-- (Md. Jannatul Alam Siam, Shadman Sakib Zaman — both with NO sale ever
-- recorded, not "went cold" after selling before). Jamil confirmed: "CX
-- non-voice agents does not have any sales target. So for this they are
-- showing in zero seller group, but they should not be here."
--
-- Checked rather than guessed: revenue_target_rules currently has rows
-- for exactly THREE teams — Telesales, CX Inbound, TS3P. CX Non-Voice,
-- Retention and Engagement have none at all. "Zero-seller" only makes
-- sense as a concept for a team that has a real revenue expectation in
-- the first place — so eligibility is now gated on "does this agent's
-- team have at least one revenue_target_rules row in force", the same
-- team-or-null-fallback resolution revenue_target_for() itself already
-- uses (team-specific row, or a generic all-teams row), checked for
-- EXISTENCE only (not resolving a specific vintage amount) since this
-- is a per-team eligibility gate, not a target lookup.
--
-- This is data-driven, not a hardcoded team list: if Jamil later adds a
-- revenue_target_rules row for Retention or Engagement, their agents
-- become zero-seller-eligible automatically from that point on, with no
-- further code change. Scope: this fixes the LIVE zero-seller
-- computation company-wide (agent_weekly_sales / agent_zero_seller_status,
-- §6.3) — it is a real, standing bug fix, not something scoped only to
-- the Deputy Manager's scorecard.
--
-- Same signature (p_first date, p_last date) as the function being
-- replaced — no drop needed, create or replace is sufficient.
create or replace function weekly_sales_eligible(p_first date, p_last date)
returns table(agent_id uuid, week_start date)
language sql stable
set search_path to 'public'
as $function$
  select u.id, w::date
    from users u
    cross join generate_series(p_first::timestamp, p_last::timestamp, interval '7 days') as w
   where u.role = 'agent'
     and u.is_active
     and u.employment_stage = 'active'
     and u.joining_date is not null
     and u.joining_date <= w::date
     and exists (
       select 1 from revenue_target_rules r
        where r.effective_from <= w::date
          and (r.team_name = u.team_name or r.team_name is null)
     )
$function$;

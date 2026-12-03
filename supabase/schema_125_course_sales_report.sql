-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL
-- Schema 125 — Course-wise Sales Report (2026-12-04)
-- Apply after 124 (adds agent_revenue_transactions.purchase_type).
--
-- Jamil's ask: course-wise sale count/revenue (% of total count, % of
-- total revenue), split by purchase type (full/installment/quarter/
-- remaining/backlog), sliceable by team/site, data updated once daily
-- (the existing revenue-sync cron — no new CRM traffic). Confirmed:
-- team-wise grouping by (team_name, site_name) — the same grouping
-- convention used everywhere else in this system (TS3P, sited at Dhaka,
-- must never pool with Dhaka Telesales — schema_039/040) — and access
-- scoped the same way as every other report (Sales Coach My/Team View,
-- Team Lead own team, Manager own chain, Deputy Manager/Super Admin
-- unrestricted).
--
-- One SECURITY DEFINER function does the real access-control work (the
-- exact WHERE-clause shape qa_agent_queue() already uses, schema_070) and
-- returns rows pre-aggregated at the finest grain this report ever needs
-- (team, site, agent, course, purchase_type) -- a few hundred to a few
-- thousand rows even over a wide period, not one row per sale. Course-wise
-- and purchase-type-wise tables, and the Team/Site/Agent filters, are all
-- just different rollups of this ONE already-scoped result set, computed
-- in the app layer (src/lib/revenue/course-sales.service.ts) -- the same
-- "one scoped source of truth, several client-side rollups" shape
-- rollup.ts already uses for the Manager dashboard.
--
-- Deliberately excluded (a scope decision, not an oversight): unattributed
-- revenue (agent_id is null) never appears here -- this report's whole
-- point is agent-wise course/type breakdown, so an inner join to users is
-- the right call, not a gap to fix. A separate "unmatched revenue" view
-- already exists for QA (revenue_coverage, §6.3) if that's ever wanted.
-- ============================================================

-- team_leader_id/team_leader_name added (2026-12-04, same day, before this was ever
-- committed) so the report can also be filtered by Team Leader, same as Team/Site/Agent
-- — Jamil's own follow-up. A changed RETURNS TABLE needs the old function dropped first
-- (§14) even though this one was never actually relied on by anyone yet.
drop function if exists course_sales_report(timestamptz, timestamptz, text);

create or replace function course_sales_report(p_from timestamptz, p_to timestamptz, p_view text default 'team')
returns table (
  team_name text,
  site_name text,
  team_leader_id uuid,
  team_leader_name text,
  agent_id uuid,
  agent_name text,
  course_name text,
  purchase_type text,
  sale_count int,
  revenue_usd numeric
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_has_rate boolean := exists (select 1 from currency_conversion_rates);
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor', 'team_lead', 'manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;
  if not v_has_rate then
    return; -- nothing to convert to USD yet
  end if;

  return query
  select
    coalesce(u.team_name, 'Unassigned'),
    coalesce(u.site_name, 'Unassigned'),
    u.team_leader_id,
    coalesce(tl.name, 'Unassigned'),
    u.id,
    u.name,
    coalesce(t.course_name, 'Not captured'),
    coalesce(t.purchase_type, 'Not captured'),
    count(*)::int,
    round(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 2)
    from agent_revenue_transactions t
    join users u on u.id = t.agent_id
    left join users tl on tl.id = u.team_leader_id
   where t.purchase_created_at >= p_from and t.purchase_created_at < p_to
     and u.role = 'agent'
     and (
       v_role in ('super_admin', 'qa_manager')
       or (v_role = 'qa_auditor' and (p_view = 'team' or u.quality_auditor_id = v_me))
       or (v_role = 'team_lead' and u.team_leader_id = v_me)
       or (v_role = 'manager' and u.id in (select a from manager_chain_ids() as a))
     )
   group by u.team_name, u.site_name, u.team_leader_id, tl.name, u.id, u.name, t.course_name, t.purchase_type
   order by 10 desc;
end;
$$;
revoke all on function course_sales_report(timestamptz, timestamptz, text) from public;
grant execute on function course_sales_report(timestamptz, timestamptz, text) to authenticated;

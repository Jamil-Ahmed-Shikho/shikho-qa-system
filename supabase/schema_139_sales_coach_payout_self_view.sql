-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — let a Sales Coach see their own
-- payout, and widen it to the My view / Team view toggle every other
-- Stage 3-6 function already follows (2026-12-14).
--
-- qa_incentive_payouts() (schema_128) refused any role but
-- super_admin/qa_manager outright -- a Sales Coach (qa_auditor) could
-- never see their own payout anywhere, including on their own dashboard
-- card ("Impact Score Portal") and the Auditor's Impact Report. Widened
-- to the same shape qa_auditor_ranking()/qa_channel_progress() already
-- use (schema_052's standing rule): qa_auditor allowed, p_view 'mine'
-- restricts to the caller's own row via the exact filter
-- qa_auditor_ranking() itself already applies internally -- passed
-- straight through rather than re-implemented here.
--
-- Old 3-arg function dropped first since the signature is changing
-- (CLAUDE.md §14).
-- ============================================================

drop function if exists qa_incentive_payouts(timestamptz, timestamptz, numeric);

create or replace function qa_incentive_payouts(
  p_from timestamptz, p_to timestamptz, p_floor numeric default null, p_view text default 'team'
)
returns table(
  auditor_id uuid, auditor_name text, total_score numeric, new_joiner_growth_pct numeric,
  sales_growth_pct numeric, audit_pct numeric, coaching_pct numeric, zero_seller_recovery_pct numeric,
  eligible boolean, floor_used numeric, coached_revenue_usd numeric, payout_rate_pct numeric, payout_bdt numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := current_app_role();
  v_floor numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    return;
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;
  if p_floor is not null then
    v_floor := p_floor;
  else
    select s.eligibility_floor into v_floor from qa_incentive_settings s where s.effective_to is null;
  end if;

  return query
  select
    r.auditor_id, r.auditor_name, r.total_score,
    r.new_joiner_growth_pct, r.sales_growth_pct, r.audit_pct, r.coaching_pct, r.zero_seller_recovery_pct,
    (r.total_score is not null and r.total_score >= v_floor) as eligible,
    v_floor,
    r.coached_revenue_usd,
    tier.revenue_share_pct as payout_rate_pct,
    case when r.total_score is not null and r.total_score >= v_floor
         then round(coalesce(tier.revenue_share_pct, 0) / 100 * coalesce(r.coached_revenue_usd, 0) * v_bdt_per_usd, 1)
         else null end as payout_bdt
  from qa_auditor_ranking(p_from, p_to, p_view) r
  left join lateral (
    select pt.revenue_share_pct
    from qa_incentive_payout_tiers pt
    where pt.effective_to is null and pt.tier_min_score <= r.total_score
    order by pt.tier_min_score desc
    limit 1
  ) tier on true
  order by r.total_score desc nulls last, r.auditor_name;
end;
$$;
revoke all on function qa_incentive_payouts(timestamptz, timestamptz, numeric, text) from public;
grant execute on function qa_incentive_payouts(timestamptz, timestamptz, numeric, text) to authenticated;

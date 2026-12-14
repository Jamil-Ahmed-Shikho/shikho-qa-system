-- ============================================================
-- SHIKHO QA SYSTEM — Trainer incentive: fix a real bug, 2026-12-13
-- Jamil, from the Impact Score Portal/slides: "investigate why not
-- eligibility showing payout amount for trainers."
--
-- Confirmed in qa_trainer_score() (schema_120): estimated_incentive_bdt
-- was gated ONLY on `r.unresolved_total = 0` (the cohort has fully
-- resolved) -- it never checked `eligible` (Trainer Score >= the
-- floor) at all. So a fully-resolved but BELOW-FLOOR cohort still
-- computed a real, non-zero revenue-based figure (e.g. a 42.3%-score
-- cohort showing ৳30) -- the one payout calculation in this system
-- that didn't gate on eligibility the way Sales Coach's
-- qa_incentive_payouts() and Deputy Manager's qa_dm_payout()/
-- qa_dm_coaching_payout() all correctly do.
--
-- Fixed by computing the score ONCE per row (a lateral subquery)
-- instead of the same expression duplicated three times inline (the
-- original style), and gating the incentive on BOTH conditions:
-- unresolved_total = 0 (we know the outcome at all) AND the score
-- clears the floor. A resolved-but-ineligible cohort now shows ৳0,
-- matching the already-correct cases elsewhere on the same report
-- (e.g. a 28% cohort already showed ৳0 -- that one was coincidentally
-- right, not because the gate existed).
-- ============================================================

create or replace function qa_trainer_score(p_from timestamptz, p_to timestamptz)
returns table(
  trainer_id uuid, trainer_name text, cohort_start date,
  trainees_total int, eligible_total int, unresolved_total int,
  certified int, not_certified int, discontinued int,
  certification_pct numeric, attrition_pct numeric,
  revenue_target_usd numeric, revenue_actual_usd numeric, revenue_achievement_pct numeric,
  trainer_score numeric, eligible boolean, floor_used numeric,
  revenue_share_pct numeric, estimated_incentive_bdt numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_w_cert numeric; v_w_rev numeric; v_w_disc numeric;
  v_floor numeric; v_share_pct numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;

  select tw.w_certification, tw.w_revenue, tw.w_discontinuation into v_w_cert, v_w_rev, v_w_disc
    from qa_trainer_weights tw where tw.effective_to is null;
  select s.eligibility_floor, s.trainer_revenue_share_pct into v_floor, v_share_pct
    from qa_incentive_settings s where s.effective_to is null;

  return query
  select
    r.trainer_id, u.name, r.cohort_start,
    r.trainees_total, r.eligible_total, r.unresolved_total,
    r.certified, r.not_certified, r.discontinued,
    case when (r.certified + r.not_certified) > 0 then round(r.certified::numeric / (r.certified + r.not_certified) * 100, 1) else null end,
    case when (r.certified + r.not_certified + r.discontinued) > 0 then round(r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100, 1) else null end,
    r.revenue_target_usd, r.revenue_actual_usd,
    case when r.revenue_target_usd > 0 then round(least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100), 1) else null end,
    sc.score,
    (r.unresolved_total = 0 and sc.score >= v_floor) as eligible,
    v_floor,
    v_share_pct,
    case
      when r.unresolved_total = 0 and sc.score >= v_floor
        then round(coalesce(r.revenue_actual_usd, 0) * v_bdt_per_usd * v_share_pct / 100, 1)
      when r.unresolved_total = 0 then 0
      else null
    end as estimated_incentive_bdt
  from qa_trainer_cohort_raw(p_from, p_to) r
  join users u on u.id = r.trainer_id
  cross join lateral (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end as score
    from (values
      (v_w_cert, case when (r.certified + r.not_certified) > 0 then r.certified::numeric / (r.certified + r.not_certified) * 100 else null end),
      (v_w_rev, case when r.revenue_target_usd > 0 then least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100) else null end),
      (v_w_disc, case when (r.certified + r.not_certified + r.discontinued) > 0 then 100 - (r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100) else null end)
    ) as x(w, v)
    where x.v is not null
  ) sc
  order by r.cohort_start desc, u.name;
end;
$function$;

grant execute on function qa_trainer_score(timestamptz, timestamptz) to authenticated;

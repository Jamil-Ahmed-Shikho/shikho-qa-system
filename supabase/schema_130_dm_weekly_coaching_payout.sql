-- Deputy Manager: Zero-Seller Coaching, PIP Coaching and Re-Audit
-- Completion are WEEKLY targets with WEEKLY payment (Jamil, 2026-12-12)
-- -- NOT monthly like the rest of qa_dm_eligibility_score. TS3P revenue
-- payment (qa_dm_payout, schema_126) stays exactly as it is: monthly,
-- and still never gated on eligibility score (unchanged by this file).
--
-- This supersedes schema_129's qa_dm_coaching_payout(uuid, date) --
-- that one scored and paid on a calendar month, which was wrong for
-- these three parameters. dm_coaching_component() and
-- dm_reaudit_completion_component() (schema_126) already take
-- arbitrary p_from/p_to, so no change was needed there -- only the
-- window they're called with, and a new weekly scoring function to
-- replace the monthly qa_dm_eligibility_score() for payout purposes.
-- qa_dm_eligibility_score() itself is left as-is: a monthly reference
-- view (still useful for "how did this DM do this month overall"),
-- not read by any payout path any more.

-- Weekly score for the 3 non-TS3P parameters only. TS3P Target
-- Achievement is deliberately NOT included here at all (not just
-- weight-0) -- it's scored and paid on its own monthly cadence via
-- qa_dm_payout(), so a weekly figure for it would be meaningless.
create or replace function qa_dm_weekly_score(p_dm_id uuid, p_week_start date)
returns table(
  dm_id uuid, dm_name text, week_start date,
  zero_seller_coaching_pct numeric, pip_coaching_pct numeric, reaudit_completion_pct numeric,
  total_score numeric, eligibility_floor numeric, eligible boolean
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_week date := sales_week_start(p_week_start); -- snap to the Saturday, same defensiveness as every other weekly function
  v_week_start timestamptz := v_week::timestamptz;
  v_week_end timestamptz := (v_week + 7)::timestamptz;
  v_w_zero numeric; v_w_pip numeric; v_w_reaudit numeric; v_floor numeric;
  v_zero numeric; v_pip numeric; v_reaudit numeric;
  v_total numeric;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;

  select w.w_zero_seller_coaching, w.w_pip_coaching, w.w_reaudit_completion, w.eligibility_floor
    into v_w_zero, v_w_pip, v_w_reaudit, v_floor
    from dm_scorecard_weights w where w.effective_to is null;

  v_zero := dm_coaching_component(p_dm_id, 'zero_seller', v_week_start, v_week_end);
  v_pip := dm_coaching_component(p_dm_id, 'pip', v_week_start, v_week_end);
  v_reaudit := dm_reaudit_completion_component(p_dm_id, v_week_start, v_week_end);

  v_total := (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values (v_w_zero, v_zero), (v_w_pip, v_pip), (v_w_reaudit, v_reaudit)) as x(w, v)
    where x.v is not null
  );

  return query
  select u.id, u.name, v_week,
         v_zero, v_pip, v_reaudit,
         v_total, v_floor,
         (v_total is not null and v_total >= v_floor)
    from users u where u.id = p_dm_id;
end;
$function$;
revoke all on function qa_dm_weekly_score(uuid, date) from public;
grant execute on function qa_dm_weekly_score(uuid, date) to authenticated;

-- Weekly coaching payout -- same score-tiered mechanic as before
-- (dm_payout_tiers, schema_129), just re-run per sales week instead
-- of per calendar month, scored off qa_dm_weekly_score() and coached
-- revenue summed over that one week only.
drop function if exists qa_dm_coaching_payout(uuid, date);
create or replace function qa_dm_coaching_payout(p_dm_id uuid, p_week_start date)
returns table(
  dm_id uuid, dm_name text, week_start date,
  total_score numeric, coached_agent_count int, coached_revenue_usd numeric,
  eligible boolean, floor_used numeric, payout_rate_pct numeric, payout_usd numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_week date := sales_week_start(p_week_start);
  v_week_start timestamptz := v_week::timestamptz;
  v_week_end timestamptz := (v_week + 7)::timestamptz;
  v_score record;
  v_rate numeric;
  v_revenue numeric := 0;
  v_count int := 0;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;

  select * into v_score from qa_dm_weekly_score(p_dm_id, v_week);

  select count(distinct agent_id), coalesce(sum(rev), 0) into v_count, v_revenue
    from (
      select ag.agent_id, agent_revenue_usd(ag.agent_id, v_week_start, v_week_end) as rev
      from (
        select distinct agent_id from dm_coaching_sessions
         where deputy_manager_id = p_dm_id and session_type in ('zero_seller', 'pip') and status = 'completed'
           and scheduled_at >= v_week_start and scheduled_at < v_week_end
      ) ag
    ) x;

  select t.revenue_share_pct into v_rate
    from dm_payout_tiers t
   where t.effective_to is null and t.tier_min_score <= v_score.total_score
   order by t.tier_min_score desc limit 1;

  return query
  select v_score.dm_id, v_score.dm_name, v_week,
         v_score.total_score, v_count, v_revenue,
         v_score.eligible, v_score.eligibility_floor,
         v_rate,
         case when v_score.eligible and v_rate is not null then round(v_rate / 100 * v_revenue, 2) else null end;
end;
$function$;
revoke all on function qa_dm_coaching_payout(uuid, date) from public;
grant execute on function qa_dm_coaching_payout(uuid, date) to authenticated;

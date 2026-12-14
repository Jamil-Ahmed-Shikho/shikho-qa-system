-- ============================================================
-- SHIKHO QA SYSTEM — Deputy Manager TS3P monthly revenue: include
-- agents who were active ON THE TEAM during that month, even if
-- they are inactive/discontinued now, 2026-12-13.
--
-- Jamil: "the inactive agents of TS3P whom were active in past
-- months should include their revenue for that month's calculation."
--
-- Before this, qa_dm_payout() only looped over agents who are
-- CURRENTLY active (is_active and employment_stage in ('ojt',
-- 'active')) -- so a real month's total silently dropped anyone who
-- has since left, even though their sales genuinely happened that
-- month and are still sitting in agent_revenue_transactions.
--
-- This system has no historical team/active-status tracking (a known
-- limitation, flagged elsewhere in this codebase -- "an agent's
-- channel is their CURRENT team_name/employment_stage, not what it
-- was on each historical week"), so there is no way to ask "was this
-- agent really on this team, really active, in month X" directly.
-- The best available, defensible proxy: still match on the agent's
-- CURRENT team_name (the one signal we do have, and the one
-- dm_owned_teams()/every other team-scoped query in this system
-- already relies on) and the CURRENT role, but drop the is_active /
-- employment_stage gate entirely -- include every agent on the team,
-- active or not. An agent who was never really active that month
-- naturally contributes $0 (agent_revenue_usd only sums what is
-- actually attributed), so this can only ADD real, previously-
-- dropped revenue, never invent any.
-- ============================================================

create or replace function qa_dm_payout(p_dm_id uuid, p_month date)
returns table(
  dm_id uuid, dm_name text, month date,
  total_revenue_usd numeric, tier_earnings_usd numeric,
  underperformer_count int, deduction_usd numeric, net_payout_usd numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_teams text[] := dm_owned_teams(p_dm_id, p_month::timestamptz);
  v_month_start date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_deduction numeric;
  v_week date;
  v_agent record;
  v_actual numeric; v_floor_sum numeric; v_vintage text; v_rate numeric;
  v_total_revenue numeric := 0; v_tier_earnings numeric := 0; v_underperformers int := 0;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;
  if array_length(v_teams, 1) is null then
    return query select p_dm_id, u.name, p_month, 0::numeric, 0::numeric, 0, 0::numeric, 0::numeric
                  from users u where u.id = p_dm_id;
    return;
  end if;

  select d.underperformer_deduction_usd into v_deduction
    from dm_payout_settings d where d.effective_to is null;

  for v_agent in
    -- Every agent currently tagged to one of the DM's teams, regardless of
    -- current active/employment_stage -- see migration comment above.
    select u.id, u.employment_stage, u.joining_date, u.team_name, u.is_active
    from users u
    where u.role = 'agent' and u.team_name = any(v_teams)
  loop
    v_actual := coalesce(agent_revenue_usd(v_agent.id, v_month_start::timestamptz, v_month_end::timestamptz), 0);

    -- A CURRENTLY INACTIVE agent with zero real revenue that month is
    -- skipped entirely -- there's no evidence they were even on this team
    -- during that specific month, so they shouldn't be charged as an
    -- underperformer for a month we can't confirm they worked. A
    -- CURRENTLY ACTIVE agent with zero revenue is still evaluated below,
    -- exactly as before -- genuinely selling nothing this month while
    -- still employed is a real underperformance signal, not a gap in data.
    if v_actual = 0 and not (v_agent.is_active and v_agent.employment_stage in ('ojt', 'active')) then
      continue;
    end if;

    v_floor_sum := 0;
    v_vintage := vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_month_start);

    for v_week in
      select distinct sales_week_start(d::date)
        from generate_series(v_month_start - 6, v_month_end - 1, interval '1 day') d
    loop
      -- majority-of-7-days rule: only count a week toward this month if
      -- 4+ of its 7 days fall inside [v_month_start, v_month_end).
      if (select count(*) from generate_series(v_week, v_week + 6, interval '1 day') d
           where d::date >= v_month_start and d::date < v_month_end) >= 4 then
        v_floor_sum := v_floor_sum + coalesce(qa_underperformer_weekly_threshold(
          vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_week), v_week
        ), 0);
      end if;
    end loop;

    v_total_revenue := v_total_revenue + v_actual;

    select t.manager_rate_pct into v_rate
      from dm_ts3p_tiers t
     where t.vintage_label = v_vintage and t.effective_to is null and t.monthly_min_rev_usd <= v_actual
     order by t.level desc
     limit 1;

    if v_rate is not null then
      v_tier_earnings := v_tier_earnings + v_actual * v_rate / 100;
    end if;

    if v_floor_sum > 0 and v_actual < v_floor_sum then
      v_underperformers := v_underperformers + 1;
    end if;
  end loop;

  return query
  select p_dm_id, u.name, p_month,
         round(v_total_revenue, 2),
         round(v_tier_earnings, 2),
         v_underperformers,
         round(v_underperformers * v_deduction, 2),
         round(greatest(0, v_tier_earnings - v_underperformers * v_deduction), 2)
    from users u where u.id = p_dm_id;
end;
$function$;

grant execute on function qa_dm_payout(uuid, date) to authenticated;

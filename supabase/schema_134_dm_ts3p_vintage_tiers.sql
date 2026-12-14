-- ============================================================
-- SHIKHO QA SYSTEM — Deputy Manager TS3P incentive: real vintage-
-- banded tiers, 2026-12-13.
--
-- Jamil shared the real Team Leader & Manager Incentive table (a
-- photo of it, twice): for each Vintage Range, THREE revenue levels
-- (Monthly Min Rev), each unlocking a higher TL/Manager incentive
-- rate, plus an "Underperformer Below (Previous LM)" floor per
-- vintage.
--
-- Checked against what was already live before building anything:
-- the "Underperformer Below" column EXACTLY matches the existing
-- qa_underperformer_thresholds table (monthly_threshold_usd: 1st
-- Month $400, 1-3 Months $500, 3-6 Months $650, 6-9 Months $750,
-- 9-12 Months $900, 1 Year Plus $1000) -- qa_dm_payout() already uses
-- it correctly via qa_underperformer_weekly_threshold(), so that part
-- needed no change.
--
-- What WAS wrong: qa_dm_payout() used a single flat two-tier rate
-- (qa_incentive_settings.payout_rate_l2_pct / _l3_pct, 0.5%/1%,
-- against 75%/100% of a percentage-based monthly target) -- the real
-- design is THREE tiers, defined as an absolute monthly-revenue
-- threshold per vintage (not a percentage of a separate target), at
-- constant rates across every vintage (Manager: 0.5% / 1.0% / 2.0%).
--
-- This migration adds that table and rewires qa_dm_payout() to it.
-- A TL Incentive column also exists in Jamil's table (1.5% / 2.0% /
-- 4.0%) for an actual Team Leader role on TS3P -- that role has no
-- incentive stream built anywhere in this system yet, so the rate is
-- stored here for later but NOT applied by anything yet (flagged,
-- not guessed -- a new stream is its own build).
-- ============================================================

create table dm_ts3p_tiers (
  id uuid primary key default gen_random_uuid(),
  vintage_label text not null,
  level int not null check (level in (1, 2, 3)),
  monthly_min_rev_usd numeric not null check (monthly_min_rev_usd >= 0),
  manager_rate_pct numeric not null check (manager_rate_pct >= 0 and manager_rate_pct <= 100),
  tl_rate_pct numeric not null check (tl_rate_pct >= 0 and tl_rate_pct <= 100),
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

create index idx_dm_ts3p_tiers_current on dm_ts3p_tiers(vintage_label, level) where effective_to is null;

alter table dm_ts3p_tiers enable row level security;

create policy dm_ts3p_tiers_select on dm_ts3p_tiers for select to authenticated
  using (current_app_role() in ('super_admin', 'qa_manager', 'qa_auditor', 'manager', 'team_lead'));

-- Super Admin / QA Manager only, versioned (close the current set, open a new one) --
-- same "supersede the whole row, never edit in place" pattern as every other
-- weights/tiers table in this system.
create or replace function set_dm_ts3p_tiers(p_rows jsonb)
returns void
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_row jsonb;
  v_count int;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or QA Manager can change TS3P incentive tiers.';
  end if;

  select count(*) into v_count from jsonb_array_elements(p_rows);
  if v_count = 0 then
    raise exception 'At least one tier row is required.';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    if not (v_row ? 'vintageLabel' and v_row ? 'level' and v_row ? 'monthlyMinRevUsd'
            and v_row ? 'managerRatePct' and v_row ? 'tlRatePct') then
      raise exception 'Each tier row needs a vintage label, level, monthly min revenue, manager rate and TL rate.';
    end if;
    if (v_row->>'level')::int not in (1, 2, 3) then
      raise exception 'Level must be 1, 2 or 3.';
    end if;
    if (v_row->>'monthlyMinRevUsd')::numeric < 0 or (v_row->>'managerRatePct')::numeric < 0
       or (v_row->>'tlRatePct')::numeric < 0 then
      raise exception 'Amounts and rates cannot be negative.';
    end if;
  end loop;

  update dm_ts3p_tiers set effective_to = now() where effective_to is null;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    insert into dm_ts3p_tiers (vintage_label, level, monthly_min_rev_usd, manager_rate_pct, tl_rate_pct, created_by)
    values (
      v_row->>'vintageLabel', (v_row->>'level')::int, (v_row->>'monthlyMinRevUsd')::numeric,
      (v_row->>'managerRatePct')::numeric, (v_row->>'tlRatePct')::numeric, current_app_user_id()
    );
  end loop;
end;
$function$;

grant execute on function set_dm_ts3p_tiers(jsonb) to authenticated;

-- Seed with the real table Jamil shared. Manager/TL rates are constant across
-- vintage in his table; stored per-row anyway since the table is naturally
-- (vintage, level)-grained and each vintage's rate can be edited independently
-- later without restructuring anything.
insert into dm_ts3p_tiers (vintage_label, level, monthly_min_rev_usd, manager_rate_pct, tl_rate_pct) values
  ('1st Month', 1, 750, 0.5, 1.5), ('1st Month', 2, 1125, 1.0, 2.0), ('1st Month', 3, 1500, 2.0, 4.0),
  ('1-3 Months', 1, 1000, 0.5, 1.0), ('1-3 Months', 2, 1500, 1.0, 2.0), ('1-3 Months', 3, 2000, 2.0, 4.0),
  ('3-6 Months', 1, 1250, 0.5, 1.0), ('3-6 Months', 2, 1875, 1.0, 2.0), ('3-6 Months', 3, 2500, 2.0, 4.0),
  ('6-9 Months', 1, 1500, 0.5, 1.0), ('6-9 Months', 2, 2250, 1.0, 2.0), ('6-9 Months', 3, 3000, 2.0, 4.0),
  ('9-12 Months', 1, 1750, 0.5, 1.0), ('9-12 Months', 2, 2625, 1.0, 2.0), ('9-12 Months', 3, 3500, 2.0, 4.0),
  ('1 Year Plus', 1, 2000, 0.5, 1.0), ('1 Year Plus', 2, 3000, 1.0, 2.0), ('1 Year Plus', 3, 4000, 2.0, 4.0);

-- Rewire qa_dm_payout(): per agent, per month, look up THEIR OWN vintage (as of
-- the month's start -- the vintage doesn't change mid-month for this purpose)
-- against dm_ts3p_tiers, and apply whichever level's own monthly_min_rev_usd
-- the agent's real monthly revenue clears (highest level that applies, else
-- no tier earnings at all). The underperformer check is UNCHANGED -- it
-- already correctly used qa_underperformer_weekly_threshold(), matching
-- Jamil's table's own "Underperformer Below" column.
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
    select u.id, u.employment_stage, u.joining_date, u.team_name
    from users u
    where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
      and u.team_name = any(v_teams)
  loop
    v_actual := coalesce(agent_revenue_usd(v_agent.id, v_month_start::timestamptz, v_month_end::timestamptz), 0);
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

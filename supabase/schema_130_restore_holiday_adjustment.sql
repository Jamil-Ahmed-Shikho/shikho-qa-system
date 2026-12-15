-- ============================================================
-- SHIKHO QA AUDIT MANAGEMENT SYSTEM
-- Schema 130 — restore the §9.4 holiday-adjustment step into
-- compute_weekly_audit_targets(), dropped a SECOND time (found 2026-12-15).
--
-- This is the exact same regression schema_098 already found and fixed once
-- (schema_094 had dropped it; schema_098 restored it, and extended it with
-- holidays.kind / the same-week working_day offset). schema_105 and then
-- schema_106 (2026-11-01) each did a full create-or-replace of this function
-- for an unrelated reason (the bonus-rule rewrite) and were evidently built
-- from a copy that predates 098's fix, so the holiday-adjustment block was
-- silently lost again. Confirmed against the LIVE deployed function body,
-- not just file history: 'Victory Day' (2026-12-16, entered 2026-12-10)
-- sits inside the current sales week (2026-12-11..17) and the live function
-- applied zero holiday adjustment to any of its 236 target rows.
--
-- Ports schema_098's holiday block onto schema_106's current shape of the
-- function (check_mode-filtered audits, the split red_score /
-- critical_fatal_recent bonus reasons) — nothing else about 105/106's bonus
-- logic changes.
--
-- One deliberate improvement over schema_098's own version, not a guess:
-- the holiday-trim "protect tier" (§9.3's order — critical fatal > PIP >
-- zero-seller > RYG red > revenue) now reads straight off the SAME
-- bonus_reasons this run already decided for the row, instead of
-- independently re-deriving is_critical/is_pip/zero_streak/ryg from
-- users/audits/pip/zero-seller a second time. schema_098's version used
-- agent_current_status.critical_fatal_count (a 4-week signal) for this;
-- schema_106 deliberately narrowed the BONUS's own fatal signal to ~1 week
-- (critical_fatal_recent) specifically so a fatal stops being protected
-- after about a week, not four. Reusing bonus_reasons keeps holiday-trim
-- protection consistent with that same, already-confirmed intent, and
-- removes a second, independent copy of the same priority logic.
-- ============================================================

create or replace function compute_weekly_audit_targets(p_as_of timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week date := sales_week_start((p_as_of at time zone 'Asia/Dhaka')::date);
  v_last_week date := v_week - 7;
  v_start timestamptz := (v_week::timestamp at time zone 'Asia/Dhaka');
  v_end timestamptz := ((v_week + 7)::timestamp at time zone 'Asia/Dhaka');
  v_bonus_lstart timestamptz := ((v_week - 7)::timestamp at time zone 'Asia/Dhaka');
  v_inserted int;
  v_updated int;
  v_frozen int;
  v_norule int;
  v_holiday_trimmed int;
  v_has_rate boolean := exists (select 1 from currency_conversion_rates);
begin
  with elig as (
    select a.id, a.team_name, a.employment_stage, a.joining_date, (a.employment_stage = 'ojt') as is_ojt,
           vintage_label_for_week(a.employment_stage, a.joining_date, v_week) as label
      from users a
     where a.role = 'agent' and a.is_active and a.employment_stage in ('ojt', 'active')
  ), base as (
    select e.id, e.team_name, e.employment_stage, e.joining_date, audit_target_for(e.is_ojt, e.label, e.team_name, v_week) as base_target from elig e
  ), flagged as (
    -- The bonus flags AS THEY STAND RIGHT NOW. Only ever used below for an agent's FIRST row of the week
    -- (the insert branch) — an existing row's bonus is left untouched (the update branch).
    select b.id, b.base_target,
           array_remove(array[
             case when exists (select 1 from agent_current_status s where s.agent_id = b.id and s.status = 'red' and s.status_reason = 'score_threshold') then 'red_score' end,
             case when exists (
                    select 1 from audits au where au.agent_id = b.id and au.status <> 'draft' and au.check_mode = 'audit'
                      and au.critical_fail = true and au.submitted_at >= v_bonus_lstart and au.submitted_at < v_end
                  ) then 'critical_fatal_recent' end,
             case when exists (
                    select 1 from pip_candidates pc join pip_cycles c on c.id = pc.pip_cycle_id
                     where pc.agent_id = b.id and pc.status = 'approved' and c.start_date <= v_week + 6 and c.end_date >= v_week) then 'pip' end,
             case when exists (select 1 from agent_zero_seller_status z where z.agent_id = b.id and z.current_streak_weeks > 0)
                   and revenue_target_for(b.employment_stage = 'ojt', vintage_label_for_week(b.employment_stage, b.joining_date, v_last_week), b.team_name, v_last_week) is not null
                  then 'zero_seller' end
           ], null) as reasons
      from base b where b.base_target is not null
  ), ins as (
    insert into agent_weekly_audit_target (agent_id, week_start, base_target, bonus_applied, bonus_reasons, final_target)
    select f.id, v_week, f.base_target, cardinality(f.reasons) > 0, f.reasons,
           f.base_target + case when cardinality(f.reasons) > 0 then 1 else 0 end
      from flagged f
     where not exists (select 1 from agent_weekly_audit_target w where w.agent_id = f.id and w.week_start = v_week)
    returning 1
  ), upd as (
    update agent_weekly_audit_target w
       set base_target = f.base_target,
           final_target = f.base_target + case when w.bonus_applied then 1 else 0 end,
           computed_at = now()
      from flagged f
     where w.agent_id = f.id and w.week_start = v_week and w.target_frozen = false
    returning 1
  )
  select (select count(*) from ins), (select count(*) from upd) into v_inserted, v_updated;

  select count(*) into v_norule from users a
   where a.role = 'agent' and a.is_active and a.employment_stage in ('ojt', 'active')
     and audit_target_for(a.employment_stage = 'ojt', vintage_label_for_week(a.employment_stage, a.joining_date, v_week), a.team_name, v_week) is null;

  -- §9.4 holiday adjustment (+ same-week working-day offset, schema_098) — RESTORED, schema_130.
  -- Clear last run's flags first (a removed holiday/working-day must not leave a stale trim behind) —
  -- final_target was already reset to base+bonus by the ins/upd step above, so this starts clean.
  update agent_weekly_audit_target
     set holiday_adjusted = false,
         adjustment_reason = case when adjustment_reason = 'holiday_adjustment' then null else adjustment_reason end
   where week_start = v_week and target_frozen = false and holiday_adjusted = true;

  with elig_sites as (
    select distinct u.site_name
      from agent_weekly_audit_target w
      join users u on u.id = w.agent_id
     where w.week_start = v_week and w.target_frozen = false and u.site_name is not null
  ), site_days as (
    select s.site_name,
           greatest(least(
             7
             - (select count(distinct h.holiday_date) from holidays h
                 where h.kind = 'holiday' and h.holiday_date >= v_week and h.holiday_date < v_week + 7
                   and (h.site_name = s.site_name or h.site_name is null))
             + (select count(distinct h.holiday_date) from holidays h
                 where h.kind = 'working_day' and h.holiday_date >= v_week and h.holiday_date < v_week + 7
                   and (h.site_name = s.site_name or h.site_name is null)),
             7), 0) as available_days
      from elig_sites s
  ), affected as (
    select w.id as target_id, w.agent_id, w.final_target, w.bonus_reasons,
           u.site_name, u.employment_stage, u.joining_date, u.team_name,
           sd.available_days
      from agent_weekly_audit_target w
      join users u on u.id = w.agent_id
      join site_days sd on sd.site_name = u.site_name
     where w.week_start = v_week and w.target_frozen = false and sd.available_days < 7
  ), ranked as (
    select a.*,
           case when 'critical_fatal_recent' = any(a.bonus_reasons) then 4
                when 'pip' = any(a.bonus_reasons) then 3
                when 'zero_seller' = any(a.bonus_reasons) then 2
                when 'red_score' = any(a.bonus_reasons) then 1
                else 0 end as protect_tier,
           case when not v_has_rate then 1.0
                else coalesce((
                  select case when revenue_target_for(a.employment_stage = 'ojt',
                                 vintage_label_for_week(a.employment_stage, a.joining_date, v_last_week), a.team_name, v_last_week) > 0
                              then (select coalesce(sum(t.revenue_amount / currency_rate_at(t.purchase_created_at)), 0)
                                      from agent_revenue_transactions t
                                     where t.agent_id = a.agent_id and t.purchase_created_at >= v_bonus_lstart and t.purchase_created_at < v_start)
                                   / revenue_target_for(a.employment_stage = 'ojt',
                                       vintage_label_for_week(a.employment_stage, a.joining_date, v_last_week), a.team_name, v_last_week)
                         end
                ), 1.0)
           end as revenue_achievement
      from affected a
  ), trim_order as (
    -- Ascending "trim first" order (§9.3 reversed): protect_tier 0 = no flags at all — trimmed
    -- first, highest revenue achievement within that tier trimmed before lower achievement. Each
    -- higher tier (zero-seller, PIP, critical fatal) is only reached once every lower tier is
    -- exhausted (every agent in it cut to the floor of 1) and the shortfall still isn't covered.
    select r.*,
           row_number() over (partition by r.site_name
             order by r.protect_tier asc, r.revenue_achievement desc, r.agent_id) as trim_seq
      from ranked r
  ), capacity as (
    select t.target_id, t.agent_id, t.site_name, t.trim_seq, greatest(t.final_target - 1, 0) as cap
      from trim_order t
  ), running as (
    select c.*,
           coalesce(sum(c.cap) over (partition by c.site_name order by c.trim_seq rows between unbounded preceding and 1 preceding), 0) as cap_before
      from capacity c
  ), site_totals as (
    select a.site_name, sum(a.final_target) as sum_final, min(a.available_days) as available_days
      from affected a group by a.site_name
  ), shortfalls as (
    select site_name, greatest(sum_final - round(sum_final * available_days / 7.0)::int, 0) as shortfall from site_totals
  ), cuts as (
    select r.target_id, r.agent_id, least(r.cap, greatest(sf.shortfall - r.cap_before, 0)) as cut_amount
      from running r join shortfalls sf on sf.site_name = r.site_name
  ), applied as (
    update agent_weekly_audit_target w
       set final_target = w.final_target - c.cut_amount,
           holiday_adjusted = true,
           adjustment_reason = case when c.cut_amount > 0 then 'holiday_adjustment' else w.adjustment_reason end,
           computed_at = now()
      from cuts c
     where w.id = c.target_id
    returning (c.cut_amount > 0) as was_cut
  )
  select count(*) filter (where was_cut) into v_holiday_trimmed from applied;

  -- §9.5: an agent discontinued mid-week owes nothing more this week — the target freezes at what was already done.
  with fz as (
    update agent_weekly_audit_target w
       set final_target = (select count(*) from audits au where au.agent_id = w.agent_id and au.status <> 'draft'
                             and au.submitted_at >= v_start and au.submitted_at < v_end),
           target_frozen = true, adjustment_reason = 'agent_discontinued', computed_at = now()
      from users u
     where u.id = w.agent_id and u.employment_stage = 'discontinued'
       and w.week_start = v_week and w.target_frozen = false
    returning 1
  )
  select count(*) into v_frozen from fz;

  return jsonb_build_object('week_start', v_week, 'inserted', v_inserted, 'updated', v_updated, 'frozen', v_frozen,
                            'agents_without_a_rule', v_norule, 'holiday_trimmed', v_holiday_trimmed);
end;
$$;
revoke all on function compute_weekly_audit_targets(timestamptz) from public;
grant execute on function compute_weekly_audit_targets(timestamptz) to service_role;

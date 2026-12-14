-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — DM coaching session-completion target (2026-12-14)
-- Jamil's correction: session-completion % should be measured against how many
-- agents actually NEEDED a session that week, not against however many the DM
-- happened to schedule. Confirmed definitions:
--   Zero-Seller: target = every agent on the DM's owned team(s) who sold nothing
--     in the LAST completed sales week before the period starts — all of them
--     should get a session THIS week.
--   PIP: target = every agent on the DM's owned team(s) currently on an approved
--     PIP whose cycle covers this period — e.g. "20 PIP agents this cycle" means
--     the DM needs at least one call listened to for each of the 20.
-- Completion rate = distinct agents of that population who got a COMPLETED
-- session in the period ÷ that target population. The recovery-rate half of
-- dm_coaching_component() is untouched — only the session-completion target
-- changes, from schema_126's "scheduled this period" to this real population.
-- ============================================================

create or replace function dm_coaching_component(p_dm_id uuid, p_type text, p_from timestamptz, p_to timestamptz)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v_was_count int; v_recovered_count int;
  v_recovery_pct numeric;
  v_w_session numeric; v_w_recovery numeric;
  v_teams text[] := dm_owned_teams(p_dm_id, p_from);
  v_target int := 0;
  v_completed int := 0;
  v_session_pct numeric;
begin
  select coaching_session_weight, coaching_recovery_weight into v_w_session, v_w_recovery
    from dm_scorecard_weights where effective_to is null;

  if array_length(v_teams, 1) is not null then
    if p_type = 'zero_seller' then
      select count(*) into v_target
        from users u
        join lateral (
          select s.is_zero_seller from agent_weekly_sales s
          where s.agent_id = u.id and s.week_start < p_from::date
          order by s.week_start desc limit 1
        ) early on true
        where u.role = 'agent' and u.is_active and u.employment_stage = 'active'
          and u.team_name = any(v_teams) and early.is_zero_seller;
    elsif p_type = 'pip' then
      select count(distinct u.id) into v_target
        from users u
        join pip_candidates pc on pc.agent_id = u.id and pc.status = 'approved'
        join pip_cycles cyc on cyc.id = pc.pip_cycle_id
          and cyc.start_date::timestamptz <= p_from and (cyc.end_date + 1)::timestamptz > p_from
        where u.role = 'agent' and u.is_active and u.team_name = any(v_teams);
    else
      raise exception 'Unknown coaching type.';
    end if;

    if v_target > 0 then
      select count(distinct ds.agent_id) into v_completed
        from dm_coaching_sessions ds
        join users u on u.id = ds.agent_id
        where ds.deputy_manager_id = p_dm_id and ds.session_type = p_type and ds.status = 'completed'
          and ds.scheduled_at >= p_from and ds.scheduled_at < p_to
          and u.team_name = any(v_teams)
          and (
            (p_type = 'zero_seller' and exists (
              select 1 from agent_weekly_sales s where s.agent_id = ds.agent_id and s.week_start < p_from::date
                and s.is_zero_seller order by s.week_start desc limit 1
            ))
            or (p_type = 'pip' and exists (
              select 1 from pip_candidates pc join pip_cycles cyc on cyc.id = pc.pip_cycle_id
              where pc.agent_id = ds.agent_id and pc.status = 'approved'
                and cyc.start_date::timestamptz <= p_from and (cyc.end_date + 1)::timestamptz > p_from
            ))
          );
    end if;
  end if;

  v_session_pct := case when v_target > 0 then least(100, v_completed::numeric / v_target * 100) else null end;

  -- Recovery half, unchanged from schema_126/130: scoped to agents the DM actually
  -- coached this period (a strict subset of the target population above) --
  -- whether this should widen to the full target population too (an uncoached
  -- zero-seller counting as "not recovered") is a separate question, not asked here.
  if p_type = 'zero_seller' then
    select count(*), count(*) filter (where later.is_zero_seller is false)
      into v_was_count, v_recovered_count
      from (select distinct agent_id from dm_coaching_sessions
             where deputy_manager_id = p_dm_id and session_type = 'zero_seller' and status = 'completed'
               and scheduled_at >= p_from and scheduled_at < p_to) ag
      join lateral (
        select s.is_zero_seller from agent_weekly_sales s
        where s.agent_id = ag.agent_id and s.week_start < p_from::date
        order by s.week_start desc limit 1
      ) early on true
      left join lateral (
        select s2.is_zero_seller from agent_weekly_sales s2
        where s2.agent_id = ag.agent_id and s2.week_start < p_to::date
        order by s2.week_start desc limit 1
      ) later on true
      where early.is_zero_seller;
    v_recovery_pct := case when v_was_count > 0 then round(v_recovered_count::numeric / v_was_count * 100, 1) else null end;
  elsif p_type = 'pip' then
    select avg(x.pct) into v_recovery_pct
      from (
        select
          case
            when pc.status in ('completed', 'failed') and pc.updated_at >= p_from and pc.updated_at < p_to
              then case when pc.status = 'completed' then 100 else 0 end
            when pc.status = 'approved' and pc.target_revenue is not null and pc.target_revenue > 0
                 and cyc.start_date::timestamptz < p_to and cyc.end_date::timestamptz >= p_from
              then least(100, round(
                coalesce(agent_revenue_usd(pc.agent_id, cyc.start_date::timestamptz, p_to), 0)
                / nullif(pc.target_revenue * d.elapsed_days / d.total_days, 0)
                * 100, 1))
            else null
          end as pct
        from (select distinct agent_id from dm_coaching_sessions
               where deputy_manager_id = p_dm_id and session_type = 'pip' and status = 'completed'
                 and scheduled_at >= p_from and scheduled_at < p_to) ag
        join pip_candidates pc on pc.agent_id = ag.agent_id
        join pip_cycles cyc on cyc.id = pc.pip_cycle_id
        cross join lateral (
          select
            extract(day from ((cyc.end_date + 1)::timestamptz - cyc.start_date::timestamptz))::numeric as total_days,
            least(
              extract(day from ((cyc.end_date + 1)::timestamptz - cyc.start_date::timestamptz))::numeric,
              greatest(0, extract(day from (least(p_to, (cyc.end_date + 1)::timestamptz) - cyc.start_date::timestamptz)))::numeric
            ) as elapsed_days
        ) d
       where pc.status in ('approved', 'completed', 'failed')
      ) x
     where x.pct is not null;
  end if;

  return (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values (v_w_session, v_session_pct), (v_w_recovery, v_recovery_pct)) as x(w, v)
    where x.v is not null
  );
end;
$$;

revoke all on function dm_coaching_component(uuid, text, timestamptz, timestamptz) from public;
grant execute on function dm_coaching_component(uuid, text, timestamptz, timestamptz) to authenticated;

-- PIP Coaching's Recovery% side was wrong -- Jamil (2026-12-12): "for PIP
-- we have talked about the weekly pace data of the pip agents. scoring
-- was supposed to be calculated based on the revenue pace." This matches
-- the original DM scorecard doc (29 Nov / 5 Dec), which this build had
-- dropped: PIP Recovery is the average, across every PIP-relevant agent
-- that week, of
--   (a) 100%/0% for anyone whose PIP concluded that week, and
--   (b) cumulative achievement-so-far / cumulative pro-rated
--       target-so-far (capped at 100%) for anyone still active
-- -- never a plain completed/failed count, which only produces a number
-- at cycle-end and sits flat (null) every week in between. schema_126's
-- dm_coaching_component() built the PIP branch as a was/recovered COUNT
-- (completed vs failed), which is exactly the cycle-end-only shape the
-- doc explicitly rejected ("now genuinely weekly instead of only scored
-- at cycle-end"). This replaces just that branch -- the session-pct /
-- recovery-pct 50/50 blend, and the zero_seller branch, are unchanged.

create or replace function dm_coaching_component(p_dm_id uuid, p_type text, p_from timestamptz, p_to timestamptz)
returns numeric
language plpgsql stable
set search_path = public
as $$
declare
  v_scheduled int; v_completed int;
  v_session_pct numeric;
  v_was_count int; v_recovered_count int;
  v_recovery_pct numeric;
  v_w_session numeric; v_w_recovery numeric;
begin
  select coaching_session_weight, coaching_recovery_weight into v_w_session, v_w_recovery
    from dm_scorecard_weights where effective_to is null;

  select count(*) filter (where status <> 'cancelled'), count(*) filter (where status = 'completed')
    into v_scheduled, v_completed
    from dm_coaching_sessions
   where deputy_manager_id = p_dm_id and session_type = p_type
     and scheduled_at >= p_from and scheduled_at < p_to;
  v_session_pct := case when v_scheduled > 0 then least(100, v_completed::numeric / v_scheduled * 100) else null end;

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
    -- Revenue pace, not a completed/failed count: each PIP-relevant
    -- agent this week scores 100/0 if their cycle concluded this week,
    -- else their cumulative achievement-to-date against a pro-rated
    -- target-to-date (capped at 100%) -- a real, non-null number every
    -- week a PIP cohort exists, not just at cycle-end.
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
  else
    raise exception 'Unknown coaching type.';
  end if;

  return (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values (v_w_session, v_session_pct), (v_w_recovery, v_recovery_pct)) as x(w, v)
    where x.v is not null
  );
end;
$$;
revoke all on function dm_coaching_component(uuid, text, timestamptz, timestamptz) from public;

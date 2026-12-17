-- ============================================================
-- SHIKHO QA SYSTEM — channel-wise Call Quality leaderboard (schema_148). Apply after 147.
-- An agent only ever sees the board of their OWN channel (users.team_name); staff may pick a channel or see all.
-- Rank is computed inside the channel. Still returns only the top 10 + the caller's own row.
-- ============================================================
drop function if exists call_quality_leaderboard(text);
create or replace function call_quality_leaderboard(p_period text, p_channel text default null)
returns table(rank int, total int, agent_id uuid, agent_name text, site_name text, team_name text,
              team_leader_name text, audits_count int, avg_percent numeric, is_me boolean, min_audits int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_from date; v_to date; v_min int; v_channel text;
  v_me uuid := current_app_user_id();
begin
  if v_me is null then return; end if;
  if p_period = 'week' then v_from := sales_week_start(v_today); v_to := v_from + 6;
  elsif p_period = 'last_week' then v_from := sales_week_start(v_today) - 7; v_to := v_from + 6;
  elsif p_period = 'month' then v_from := date_trunc('month', v_today)::date; v_to := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  else raise exception 'Period must be week, last_week or month.'; end if;
  v_min := case when p_period = 'month' then 4 else 2 end;
  -- An agent is always pinned to their own channel, whatever was asked for.
  if current_app_role() = 'agent' then
    select coalesce(me.team_name, '~none~') into v_channel from users me where me.id = v_me;
  else
    v_channel := nullif(btrim(coalesce(p_channel, '')), '');
  end if;

  return query
  with agg as (
    select a.agent_id as aid, count(*)::int as n, round(avg(coalesce(a.score_percent, 0)), 1) as avg_pct
    from audits a
    join users u on u.id = a.agent_id
    where a.status <> 'draft' and a.check_mode = 'audit' and a.superseded_by is null
      and (a.submitted_at at time zone 'Asia/Dhaka')::date between v_from and v_to
      and u.role = 'agent' and u.is_active and u.employment_stage = 'active'
      and (v_channel is null or u.team_name = v_channel)
    group by a.agent_id
    having count(*) >= v_min
  ),
  rk as (
    select g.aid, g.n, g.avg_pct, (rank() over (order by g.avg_pct desc, g.n desc))::int as rnk, (count(*) over ())::int as tot
    from agg g
  )
  select rk.rnk, rk.tot, u.id, u.name, u.site_name, u.team_name, tl.name, rk.n, rk.avg_pct, (u.id = v_me), v_min
  from rk
  join users u on u.id = rk.aid
  left join users tl on tl.id = u.team_leader_id
  where rk.rnk <= 10 or u.id = v_me
  order by rk.rnk, u.name;
end;
$$;
revoke all on function call_quality_leaderboard(text, text) from public;
grant execute on function call_quality_leaderboard(text, text) to authenticated;

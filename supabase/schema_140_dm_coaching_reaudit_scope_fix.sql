-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager coaching/re-audit
-- scope corrections (2026-12-15), from Jamil's own feedback after
-- checking the live /admin/dm-coaching page:
--   1. "Deputy manager will take care of zero seller from the
--      telesales. Means Dhaka, Jashore and TS3P zero sellers. not
--      only TS3P zero sellers." — dm_coaching_candidates()'s
--      zero_seller branch was scoped to dm_owned_teams() alone
--      (TS3P only, dm_channel_ownership's single seeded row), so
--      Dhaka/Jashore Telesales zero-sellers never showed up.
--   2. "Deputy manager will re audit the audited calls from the
--      sales coach only not from the team leaders. Here, also he
--      will re-audit from all channels audited calls/chats like
--      Telesales, customer experience, retention, TS3P." —
--      dm_reaudit_candidates() had NO role filter at all (a Team
--      Lead's own self-audit on their team could be listed exactly
--      like a Sales Coach's), AND was scoped to dm_owned_teams()
--      (TS3P only) instead of every channel.
--
-- A CLAUDE-MADE CALL, flag if wrong: (1) is read as widening the
-- COACHING duty only, not the Deputy Manager's TS3P revenue-share
-- payout or TS3P Target Achievement score — both of those still read
-- dm_owned_teams() directly (schema_126, unchanged by this file) and
-- stay TS3P-only, since the message was specifically about "zero
-- seller" coverage, never about payout. (2) is read literally as
-- "every channel, no team restriction at all" for re-audit
-- eligibility — dm_owned_teams() is dropped entirely from
-- dm_reaudit_candidates(), not widened, since the message names ALL
-- channels including ones Ikramul doesn't own (CX, Retention).
--
-- Apply after schema_139.
-- ============================================================

-- ---- 1. Zero-seller coaching scope: owned team(s) UNION Telesales,
--         kept separate from dm_owned_teams() itself so payout/
--         eligibility math (schema_126) is never touched by this.
--         PIP coaching is UNCHANGED (still dm_owned_teams() alone) —
--         Jamil's message named zero-seller only.
create or replace function dm_zero_seller_coaching_teams(p_dm_id uuid, p_as_of timestamptz default now())
returns text[]
language sql stable
set search_path = public
as $$
  select array(
    select distinct t from unnest(dm_owned_teams(p_dm_id, p_as_of) || array['Telesales']::text[]) as t
  )
$$;
revoke all on function dm_zero_seller_coaching_teams(uuid, timestamptz) from public;
grant execute on function dm_zero_seller_coaching_teams(uuid, timestamptz) to authenticated, service_role;

create or replace function dm_coaching_candidates(p_dm_id uuid)
returns table (
  agent_id uuid, agent_name text, team_name text, site_name text,
  coaching_type text, context text,
  last_session_at timestamptz, last_session_status text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_zero_teams text[] := dm_zero_seller_coaching_teams(p_dm_id);
  v_pip_teams text[] := dm_owned_teams(p_dm_id);
begin
  if v_role not in ('super_admin', 'qa_manager') then return; end if;

  return query
  select u.id, u.name, u.team_name, u.site_name,
         'zero_seller'::text,
         zss.current_streak_weeks::text || ' week' || (case when zss.current_streak_weeks = 1 then '' else 's' end)
           || ' zero-seller' || (case when zss.last_sale_date is not null then ' — last sale ' || to_char(zss.last_sale_date, 'DD Mon') else '' end),
         ls.scheduled_at, ls.status
    from agent_zero_seller_status zss
    join users u on u.id = zss.agent_id
    left join lateral (
      select s.scheduled_at, s.status from dm_coaching_sessions s
       where s.deputy_manager_id = p_dm_id and s.agent_id = zss.agent_id and s.session_type = 'zero_seller'
       order by s.scheduled_at desc limit 1
    ) ls on true
   where zss.current_streak_weeks > 0
     and u.role = 'agent' and u.is_active and u.team_name = any (v_zero_teams)

  union all

  select u.id, u.name, u.team_name, u.site_name,
         'pip'::text,
         'PIP' || (case when pc.target_revenue is not null then ' — target $' || pc.target_revenue::text else '' end)
           || ' — cycle ends ' || to_char(cyc.end_date, 'DD Mon'),
         ls.scheduled_at, ls.status
    from pip_candidates pc
    join pip_cycles cyc on cyc.id = pc.pip_cycle_id
    join users u on u.id = pc.agent_id
    left join lateral (
      select s.scheduled_at, s.status from dm_coaching_sessions s
       where s.deputy_manager_id = p_dm_id and s.agent_id = pc.agent_id and s.session_type = 'pip'
       order by s.scheduled_at desc limit 1
    ) ls on true
   where pc.status = 'approved'
     and u.role = 'agent' and u.is_active and u.team_name = any (v_pip_teams)

  order by 5, 2;
end;
$function$;
revoke all on function dm_coaching_candidates(uuid) from public;
grant execute on function dm_coaching_candidates(uuid) to authenticated;

-- ---- 2. Re-audit candidates: company-wide (every channel), and only
--         an audit a Sales Coach (qa_auditor) actually scored — a
--         Team Lead's own self-audit on their team is excluded.
create or replace function dm_reaudit_candidates(p_dm_id uuid, p_limit int default 50)
returns table (
  audit_id uuid, agent_id uuid, agent_name text, sales_coach_id uuid, sales_coach_name text,
  score_percent numeric, submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
begin
  if v_role not in ('super_admin', 'qa_manager') then return; end if;

  return query
  select a.id, u.id, u.name, sc.id, sc.name, a.score_percent, a.submitted_at
    from audits a
    join users u on u.id = a.agent_id
    join users sc on sc.id = a.auditor_id
   where a.check_mode = 'audit' and a.status = 'submitted'
     and sc.role = 'qa_auditor'
     and not exists (select 1 from dm_reaudit_assignments ra where ra.original_audit_id = a.id)
   order by a.submitted_at desc
   limit p_limit;
end;
$function$;
revoke all on function dm_reaudit_candidates(uuid, int) from public;
grant execute on function dm_reaudit_candidates(uuid, int) to authenticated;

-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — Deputy Manager (Quality &
-- Training) Scorecard (2026-12-05)
-- ============================================================
-- NOT YET APPLIED. Drafted ahead of approval so the build is instant
-- the moment Jamil's line manager signs off — same convention as
-- schema_120/121 ("make the schema ready... but don't push now").
-- Apply after schema_125. Test every function against the live
-- database (impersonating a real qa_manager session, §14's own
-- lesson about RLS/role checks never being provable from a bare
-- SUPABASE_DB_URL connection) before relying on it.
--
-- Source: "Deputy Manager (Quality & Training) — JD & Scorecard"
-- doc, rev 28 (2026-12-05) — read fresh before writing this file,
-- not from memory. Four Eligibility parameters, 70% monthly floor,
-- payout = the existing Team Lead/Manager revenue-share table
-- applied to TS3P, with its own $3/agent underperformer deduction
-- (CONFIRMED by Jamil 2026-12-05, same session as this file).
--
-- WHAT'S ALREADY LIVE-READY, NO NEW CODE NEEDED:
--   - TS3P Target Achievement (40%) — pure arithmetic over existing
--     functions (agent_revenue_usd, revenue_target_for,
--     vintage_label_for_week, sales_week_start). Built below as
--     part of qa_dm_eligibility_score().
--   - Induction session, calibration-session organizing — no
--     scorecard mechanism; calibration is already permitted by the
--     qa_manager role today, no system change (per the JD doc).
--   - Widening PIP to admit TS3P (pip_policies.scoped_teams) is an
--     ADMIN ACTION on the already-built PIP policy screen
--     (set_pip_policy(), schema_042/123 — 6-arg live signature,
--     p_scoped_teams text[]) — not a schema change. Flagged here,
--     not done here: it's Jamil's own scope decision, not a gap to
--     patch. Until it happens, PIP Coaching's Recovery% half reads
--     structurally empty for TS3P (no TS3P agent can ever be a PIP
--     candidate), same as the doc's own "N/A until that's widened".
--
-- WHAT THIS FILE BUILDS, NET-NEW:
--   1. dm_channel_ownership — which team(s) a given Deputy Manager
--      owns (generic, not hardcoded to Ikram/TS3P — same genericity
--      lesson already applied to qa_trainer_score() not being
--      hardcoded to Sabiha).
--   2. dm_scorecard_weights, dm_payout_settings — versioned admin
--      settings (weights, floor, underperformer deduction amount).
--   3. dm_coaching_sessions — new tracking for Zero-Seller Coaching
--      and PIP Coaching, tagged separately from a Sales Coach's own
--      briefings so credit is never blended (per the doc).
--   4. audits.check_mode widened with a THIRD value,
--      'dm_calibration_reaudit' — reuses write_audit_results()
--      UNCHANGED (it has no check_mode guard at all; that's
--      precisely why schema_073 needed a SEPARATE
--      submit_sample_check() for its own new value, not a branch
--      inside write_audit_results()) and reuses the entire scorecard
--      UI. Every one of the ~40 existing "check_mode = 'audit'"
--      exclusion filters across this codebase (schema_074 onward)
--      AUTOMATICALLY excludes this new value too, for free — none
--      of those call sites need touching.
--   5. dm_reaudit_assignments — the re-audit queue/link table (a
--      satellite pointing INTO audits, not a new column on it —
--      §14's "duplicate narrowly rather than widen a shared table"
--      lesson, same reasoning Review Request's own re-audit link
--      used when it stayed inside a dedicated column rather than
--      spreading across the table's many existing policies).
--   6. qa_dm_eligibility_score(), qa_dm_payout() — the two reporting
--      functions, mirroring qa_auditor_ranking()/qa_incentive_payouts()'s
--      shape exactly.
--
-- OPEN ASSUMPTIONS — Claude-made calls, NOT asked, flag if wrong:
--   (a) The Zero-Seller Coaching / PIP Coaching blend ("sessions
--       scheduled & completed blended with Recovery%") has no
--       confirmed split in the doc. Defaulted to 50/50 here
--       (v_coaching_session_weight / v_coaching_recovery_weight
--       below, admin-editable, NOT hardcoded 50/50 in the function
--       body) — change the stored row, no migration needed, if
--       Jamil wants a different split.
--   (b) "Sessions scheduled & completed" is read as a plain
--       completion rate (completed ÷ scheduled THIS PERIOD) — no
--       quota/target number was given for either coaching type
--       (unlike Re-Audit Completion's explicit "2/week per Sales
--       Coach"), so none is invented here.
--   (c) Re-Audit Completion's quota denominator uses the CURRENT
--       count of active Sales Coaches (role = 'qa_auditor',
--       is_active), not a point-in-time snapshot at period start —
--       matches the doc's own "5 active Sales Coaches today -> 10/week"
--       phrasing, which is itself a live, not frozen, count.
--   (d) TS3P Target Achievement in the master function uses the
--       SAME "trailing 3-week average, agent-wise, pooled" reading
--       already in the doc's worked example — computed fresh over
--       the trailing 3 completed sales weeks ending before the
--       scored month's end, not re-derived differently.
--   (e) dm_underperformer_deduction_usd defaults to 3 (confirmed by
--       Jamil this session) in its OWN settings table rather than a
--       new column on qa_incentive_settings — the two programs'
--       deduction amounts ($2 Sales Coach weekly, $3 Deputy Manager
--       monthly) are independent dials, never meant to move together.
-- ============================================================

-- ==== 1. Which team(s) a Deputy Manager owns ====
-- A many-to-many, time-boxed mapping (not a single column on users)
-- so a second Deputy Manager, or a channel reassignment, needs no
-- code change — same genericity principle as qa_trainer_score()'s
-- trainer_id-driven design, never hardcoded to one name.
create table if not exists dm_channel_ownership (
  id uuid primary key default gen_random_uuid(),
  deputy_manager_id uuid not null references users(id),
  team_name text not null,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

insert into dm_channel_ownership (deputy_manager_id, team_name, created_by)
select u.id, 'TS3P', null
from users u
where u.email = 'ikramul.hasan@shikho.com'
  and not exists (
    select 1 from dm_channel_ownership o
    where o.deputy_manager_id = u.id and o.team_name = 'TS3P' and o.effective_to is null
  );

create or replace function dm_owned_teams(p_dm_id uuid, p_as_of timestamptz default now())
returns text[]
language sql stable
set search_path = public
as $$
  select coalesce(array_agg(o.team_name), '{}'::text[])
    from dm_channel_ownership o
   where o.deputy_manager_id = p_dm_id
     and o.effective_from <= p_as_of
     and (o.effective_to is null or o.effective_to > p_as_of)
$$;
revoke all on function dm_owned_teams(uuid, timestamptz) from public;
grant execute on function dm_owned_teams(uuid, timestamptz) to authenticated, service_role;

-- ==== 2. Versioned scorecard settings ====
-- Same "supersede the whole set, never edit one row in place"
-- pattern as every other policy table in this system.
create table if not exists dm_scorecard_weights (
  id uuid primary key default gen_random_uuid(),
  w_ts3p_target numeric not null,
  w_zero_seller_coaching numeric not null,
  w_pip_coaching numeric not null,
  w_reaudit_completion numeric not null,
  eligibility_floor numeric not null,
  coaching_session_weight numeric not null default 50,  -- within each coaching parameter's own 100: session-completion half
  coaching_recovery_weight numeric not null default 50, -- within each coaching parameter's own 100: recovery% half
  reaudit_quota_per_coach_weekly int not null default 2,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

insert into dm_scorecard_weights
  (w_ts3p_target, w_zero_seller_coaching, w_pip_coaching, w_reaudit_completion, eligibility_floor, created_by)
select 40, 20, 20, 20, 70, null
where not exists (select 1 from dm_scorecard_weights where effective_to is null);

create or replace function set_dm_scorecard_weights(
  p_ts3p_target numeric, p_zero_seller_coaching numeric, p_pip_coaching numeric, p_reaudit_completion numeric,
  p_eligibility_floor numeric, p_coaching_session_weight numeric, p_coaching_recovery_weight numeric,
  p_reaudit_quota_per_coach_weekly int
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_sum numeric;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set the Deputy Manager scorecard weights.';
  end if;
  v_sum := coalesce(p_ts3p_target, 0) + coalesce(p_zero_seller_coaching, 0)
         + coalesce(p_pip_coaching, 0) + coalesce(p_reaudit_completion, 0);
  if abs(v_sum - 100) > 0.01 then
    raise exception 'The four Eligibility weights must add up to 100 (got %).', v_sum;
  end if;
  if abs(coalesce(p_coaching_session_weight, 0) + coalesce(p_coaching_recovery_weight, 0) - 100) > 0.01 then
    raise exception 'The coaching session/recovery blend must add up to 100.';
  end if;

  update dm_scorecard_weights set effective_to = now() where effective_to is null;

  insert into dm_scorecard_weights
    (w_ts3p_target, w_zero_seller_coaching, w_pip_coaching, w_reaudit_completion, eligibility_floor,
     coaching_session_weight, coaching_recovery_weight, reaudit_quota_per_coach_weekly, effective_from, created_by)
  values
    (p_ts3p_target, p_zero_seller_coaching, p_pip_coaching, p_reaudit_completion, p_eligibility_floor,
     p_coaching_session_weight, p_coaching_recovery_weight, p_reaudit_quota_per_coach_weekly, now(), current_app_user_id())
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function set_dm_scorecard_weights(numeric, numeric, numeric, numeric, numeric, numeric, numeric, int) from public;
grant execute on function set_dm_scorecard_weights(numeric, numeric, numeric, numeric, numeric, numeric, numeric, int) to authenticated;

-- Payout mechanics — deliberately its OWN settings row, not a new
-- column on qa_incentive_settings (assumption e, above): the two
-- revenue-share tiers are confirmed to be the SAME numbers the Sales
-- Coach program already uses (payout_rate_l2_pct/_l3_pct,
-- qa_incentive_settings) — "apply the existing table directly" — so
-- qa_dm_payout() below reads those as-is. Only the deduction amount
-- ($3, independent of the Sales Coach's own $2) is new and lives here.
create table if not exists dm_payout_settings (
  id uuid primary key default gen_random_uuid(),
  underperformer_deduction_usd numeric not null default 3,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);
insert into dm_payout_settings (underperformer_deduction_usd, created_by)
select 3, null where not exists (select 1 from dm_payout_settings where effective_to is null);

create or replace function set_dm_underperformer_deduction(p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set this.';
  end if;
  update dm_payout_settings set effective_to = now() where effective_to is null;
  insert into dm_payout_settings (underperformer_deduction_usd, effective_from, created_by)
  values (p_amount, now(), current_app_user_id())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function set_dm_underperformer_deduction(numeric) from public;
grant execute on function set_dm_underperformer_deduction(numeric) to authenticated;

-- ==== 3. Coaching-session tracking (Zero-Seller + PIP) ====
-- Deliberately NOT the existing `briefings` table: briefings requires
-- audit_id not null unique (schema_021) — a zero-seller/PIP coaching
-- session isn't audit-triggered at all, and reusing briefings would
-- also blend this credit with a Sales Coach's own coaching metric,
-- which the JD doc explicitly says must never happen. A small,
-- independent table instead — same "duplicate narrowly" call as the
-- reaudit link table below.
create table if not exists dm_coaching_sessions (
  id uuid primary key default gen_random_uuid(),
  deputy_manager_id uuid not null references users(id),
  agent_id uuid not null references users(id),
  session_type text not null check (session_type in ('zero_seller', 'pip')),
  scheduled_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dm_coaching_sessions_dm_idx on dm_coaching_sessions(deputy_manager_id, session_type, scheduled_at);
create index if not exists dm_coaching_sessions_agent_idx on dm_coaching_sessions(agent_id, session_type);

alter table dm_coaching_sessions enable row level security;

drop policy if exists dm_coaching_sessions_select on dm_coaching_sessions;
create policy dm_coaching_sessions_select on dm_coaching_sessions
  for select to authenticated
  using (
    current_app_role() in ('super_admin', 'qa_manager')
    or deputy_manager_id = current_app_user_id()
  );
-- No direct insert/update/delete policy for anyone — written only
-- through the two functions below, same "functions are the only
-- writer" shape as capa_repeat_mistakes / disputes-successor tables.

create or replace function dm_log_coaching_session(
  p_agent_id uuid, p_session_type text, p_scheduled_at timestamptz, p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Deputy Manager (or Super Admin) can log a coaching session.';
  end if;
  if p_session_type not in ('zero_seller', 'pip') then
    raise exception 'Unknown session type.';
  end if;
  insert into dm_coaching_sessions (deputy_manager_id, agent_id, session_type, scheduled_at, notes)
  values (current_app_user_id(), p_agent_id, p_session_type, p_scheduled_at, nullif(btrim(p_notes), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function dm_log_coaching_session(uuid, text, timestamptz, text) from public;
grant execute on function dm_log_coaching_session(uuid, text, timestamptz, text) to authenticated;

create or replace function dm_set_coaching_session_status(p_session_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row dm_coaching_sessions%rowtype;
begin
  select * into v_row from dm_coaching_sessions where id = p_session_id;
  if not found then
    raise exception 'Coaching session not found.';
  end if;
  if current_app_role() not in ('super_admin', 'qa_manager') or
     (current_app_role() = 'qa_manager' and v_row.deputy_manager_id <> current_app_user_id()) then
    raise exception 'You can only update your own coaching sessions.';
  end if;
  if p_status not in ('scheduled', 'completed', 'cancelled') then
    raise exception 'Unknown status.';
  end if;
  update dm_coaching_sessions set status = p_status, updated_at = now() where id = p_session_id;
end;
$$;
revoke all on function dm_set_coaching_session_status(uuid, text) from public;
grant execute on function dm_set_coaching_session_status(uuid, text) to authenticated;

-- ==== 4. check_mode widened — a third value, see preamble ====
alter table audits drop constraint if exists audits_check_mode_check;
alter table audits add constraint audits_check_mode_check
  check (check_mode in ('audit', 'sample_check', 'dm_calibration_reaudit'));

comment on column audits.check_mode is
  'audit = the real, scored QA audit. sample_check = a Special-Check-only log with no rubric scoring '
  '(schema_073). dm_calibration_reaudit = a Deputy Manager''s hidden re-score of an already-submitted '
  'audit, for Re-Audit Completion (schema_126) — uses the same full rubric scorecard/write_audit_results() '
  'as a real audit, but is excluded from every "check_mode = ''audit''" count/target/RYG/email already in '
  'this codebase for free, the same way sample_check already is.';

-- APPLICATION-CODE FOLLOW-UP (not SQL, flagged not built here — same
-- staged "schema first, screens after" discipline as every other
-- feature in this system):
--   - /audits/[id] must treat check_mode = 'dm_calibration_reaudit'
--     like 'audit' for rendering (full Scorecard, not SampleCheckForm)
--     but like 'sample_check' for side-effects: no audit-submitted
--     email, no coaching-schedule prompt, no CAPA/Review-Request
--     eligibility (mirror schema_078's existing
--     "check_mode = 'sample_check' -> no Review Request" guard with
--     an added OR for this new value).
--   - A queue screen for the Deputy Manager ("assign a re-audit",
--     dm_assign_reaudit() below) and a review screen for completing
--     one through the ordinary scorecard.
--   - Hide the quality/deviation score from both the Deputy Manager
--     and the original Sales Coach until the re-audit is submitted —
--     dm_reaudit_assignments has no read policy at all below
--     (functions-only), so this is already true at the database
--     layer; the screen just needs to not show deviation_points/
--     quality_pct before completed_at is set (which the function
--     never populates early).

-- ==== 5. Re-audit assignment / link table ====
-- A satellite pointing INTO audits, not a new column on audits
-- itself (§14 — don't widen a heavily-RLS'd shared table for one
-- caller). Deliberately no read policy for anyone below: visibility
-- goes entirely through the two functions that follow, which do
-- their own role check and never leak deviation_points/quality_pct
-- before completed_at is set.
create table if not exists dm_reaudit_assignments (
  id uuid primary key default gen_random_uuid(),
  deputy_manager_id uuid not null references users(id),
  original_audit_id uuid not null unique references audits(id),
  sales_coach_id uuid not null references users(id),
  reaudit_audit_id uuid unique references audits(id),
  assigned_at timestamptz not null default now(),
  deviation_points numeric,
  quality_pct numeric,
  completed_at timestamptz
);
alter table dm_reaudit_assignments enable row level security;
-- No policies at all — functions only (security definer below), same
-- "nobody reads this table directly" shape as the scorecard tables
-- themselves (§4's write_audit_results() note).

-- 2pt deviation -> 100%, 10pt -> 0%, linear in between, clamped
-- outside — exactly the banding described in the JD doc.
create or replace function dm_quality_band(p_deviation numeric)
returns numeric
language sql immutable
as $$
  select case
    when p_deviation is null then null
    when p_deviation <= 2 then 100
    when p_deviation >= 10 then 0
    else round(100 - (p_deviation - 2) / (10 - 2) * 100, 1)
  end
$$;

create or replace function dm_assign_reaudit(p_original_audit_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orig audits%rowtype;
  v_new_id uuid;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Deputy Manager (or Super Admin) can assign a re-audit.';
  end if;
  select * into v_orig from audits where id = p_original_audit_id;
  if not found then
    raise exception 'Audit not found.';
  end if;
  if v_orig.check_mode <> 'audit' or v_orig.status <> 'submitted' then
    raise exception 'Only a submitted, real audit can be assigned for calibration re-audit.';
  end if;
  if exists (select 1 from dm_reaudit_assignments where original_audit_id = p_original_audit_id) then
    raise exception 'This audit has already been assigned for a calibration re-audit.';
  end if;

  insert into audits (
    audit_type, agent_id, auditor_id, rubric_id, item_reference,
    crm_lead_id, crm_call_id, call_started_at, call_ended_at, call_recording_url,
    call_status, call_destination, check_mode, status
  )
  select
    v_orig.audit_type, v_orig.agent_id, current_app_user_id(), v_orig.rubric_id, v_orig.item_reference,
    v_orig.crm_lead_id, null, v_orig.call_started_at, v_orig.call_ended_at, v_orig.call_recording_url,
    v_orig.call_status, v_orig.call_destination, 'dm_calibration_reaudit', 'draft'
  returning id into v_new_id;
  -- crm_call_id deliberately left null, not copied from the original —
  -- idx_audits_crm_call_id is unique on crm_call_id where
  -- check_mode/review_request_id narrowing already exists for the
  -- Review Request re-audit (schema_048); rather than widen that
  -- partial index's WHERE clause a second time for a second re-audit
  -- kind, this one simply never claims the call slot — it doesn't need
  -- to, since dm_reaudit_assignments is itself the uniqueness guard
  -- (one assignment per original_audit_id) and the recording is loaded
  -- by the review screen directly off call_recording_url, not re-fetched
  -- by crm_call_id.

  insert into dm_reaudit_assignments (deputy_manager_id, original_audit_id, sales_coach_id, reaudit_audit_id)
  values (current_app_user_id(), p_original_audit_id, v_orig.auditor_id, v_new_id);

  return v_new_id;
end;
$$;
revoke all on function dm_assign_reaudit(uuid) from public;
grant execute on function dm_assign_reaudit(uuid) to authenticated;

-- Fires once the re-audit itself is submitted through the ordinary
-- write_audit_results() path (unchanged) — same "a trigger on the
-- status flip" shape CAPA already uses (schema_028) for its own
-- capa_status transition.
create or replace function dm_reaudit_completed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assignment dm_reaudit_assignments%rowtype;
  v_orig_score numeric;
begin
  if new.check_mode = 'dm_calibration_reaudit' and new.status = 'submitted'
     and (old.status is distinct from 'submitted') then
    select * into v_assignment from dm_reaudit_assignments where reaudit_audit_id = new.id;
    if found then
      select score_percent into v_orig_score from audits where id = v_assignment.original_audit_id;
      update dm_reaudit_assignments
         set deviation_points = abs(coalesce(v_orig_score, 0) - coalesce(new.score_percent, 0)),
             quality_pct = dm_quality_band(abs(coalesce(v_orig_score, 0) - coalesce(new.score_percent, 0))),
             completed_at = now()
       where reaudit_audit_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists dm_reaudit_completed_trg on audits;
create trigger dm_reaudit_completed_trg
  after update on audits
  for each row execute function dm_reaudit_completed();

-- ==== 6. The two reporting functions ====

-- TS3P Target Achievement — pooled ratio over the trailing 3
-- completed sales weeks ending before p_month's end, agent-wise
-- (assumption d). Internal helper, not granted directly.
create or replace function dm_ts3p_target_achievement(p_dm_id uuid, p_month date)
returns numeric
language plpgsql stable
set search_path = public
as $$
declare
  v_teams text[] := dm_owned_teams(p_dm_id, p_month::timestamptz);
  v_month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_week3 date := sales_week_start(v_month_end - 1); -- the last completed sales week as of this month's end
  v_actual numeric := 0;
  v_target numeric := 0;
  v_week date;
  v_agent record;
begin
  if array_length(v_teams, 1) is null then
    return null;
  end if;
  for v_week in select generate_series(v_week3 - 14, v_week3, interval '7 days')::date loop
    for v_agent in
      select u.id, u.employment_stage, u.joining_date, u.team_name
      from users u
      where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
        and u.team_name = any(v_teams)
    loop
      v_actual := v_actual + coalesce(agent_revenue_usd(v_agent.id, v_week::timestamptz, (v_week + 7)::timestamptz), 0);
      v_target := v_target + coalesce(revenue_target_for(
        v_agent.employment_stage = 'ojt',
        vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_week),
        v_agent.team_name, v_week
      ), 0);
    end loop;
  end loop;
  if v_target <= 0 then
    return null;
  end if;
  return round(least(100, v_actual / v_target * 100), 1);
end;
$$;
revoke all on function dm_ts3p_target_achievement(uuid, date) from public;

-- Zero-Seller / PIP Coaching — session completion rate blended with
-- Recovery% of the agents he's completed a session with of that type,
-- company-wide (not team-scoped — confirmed 5 Dec in the doc).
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
  elsif p_type = 'pip' then
    select count(*), count(*) filter (where pc.status = 'completed')
      into v_was_count, v_recovered_count
      from (select distinct agent_id from dm_coaching_sessions
             where deputy_manager_id = p_dm_id and session_type = 'pip' and status = 'completed'
               and scheduled_at >= p_from and scheduled_at < p_to) ag
      join pip_candidates pc on pc.agent_id = ag.agent_id
     where pc.status in ('completed', 'failed') and pc.updated_at >= p_from and pc.updated_at < p_to;
  else
    raise exception 'Unknown coaching type.';
  end if;

  v_recovery_pct := case when v_was_count > 0 then round(v_recovered_count::numeric / v_was_count * 100, 1) else null end;

  return (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values (v_w_session, v_session_pct), (v_w_recovery, v_recovery_pct)) as x(w, v)
    where x.v is not null
  );
end;
$$;
revoke all on function dm_coaching_component(uuid, text, timestamptz, timestamptz) from public;

-- Re-Audit Completion — Completion rate x Quality score, literally
-- multiplied as fractions (confirmed 5 Dec — NOT a weighted average
-- like the other three parameters).
create or replace function dm_reaudit_completion_component(p_dm_id uuid, p_from timestamptz, p_to timestamptz)
returns numeric
language plpgsql stable
set search_path = public
as $$
declare
  v_quota_per_coach int;
  v_active_coaches int;
  v_quota numeric;
  v_completed int;
  v_completion_rate numeric;
  v_quality_pct numeric;
  v_weeks numeric := greatest(1, extract(epoch from (p_to - p_from)) / (7 * 24 * 3600));
begin
  select reaudit_quota_per_coach_weekly into v_quota_per_coach from dm_scorecard_weights where effective_to is null;
  select count(*) into v_active_coaches from users where role = 'qa_auditor' and is_active;
  v_quota := v_quota_per_coach * v_active_coaches * v_weeks;

  select count(*), avg(quality_pct) into v_completed, v_quality_pct
    from dm_reaudit_assignments
   where deputy_manager_id = p_dm_id and completed_at >= p_from and completed_at < p_to;

  if v_quota <= 0 then
    return null;
  end if;
  v_completion_rate := least(1, coalesce(v_completed, 0) / v_quota);
  if v_quality_pct is null then
    return round(v_completion_rate * 100, 1); -- nothing completed yet this period -> quality side has no data; score on completion alone
  end if;
  return round(v_completion_rate * (v_quality_pct / 100) * 100, 1);
end;
$$;
revoke all on function dm_reaudit_completion_component(uuid, timestamptz, timestamptz) from public;

-- The master Eligibility score — one row per Deputy Manager per
-- calendar month, same "majority of 7 days decides which month a
-- sales week counts toward" rule as every other monthly rollup in
-- this system (§6.4/§9).
create or replace function qa_dm_eligibility_score(p_dm_id uuid, p_month date)
returns table(
  dm_id uuid, dm_name text, month date,
  ts3p_target_pct numeric, zero_seller_coaching_pct numeric, pip_coaching_pct numeric, reaudit_completion_pct numeric,
  total_score numeric, eligibility_floor numeric, eligible boolean
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_month_start timestamptz := date_trunc('month', p_month)::timestamptz;
  v_month_end timestamptz := (date_trunc('month', p_month) + interval '1 month')::timestamptz;
  v_w_ts3p numeric; v_w_zero numeric; v_w_pip numeric; v_w_reaudit numeric; v_floor numeric;
  v_ts3p numeric; v_zero numeric; v_pip numeric; v_reaudit numeric;
  v_total numeric;
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;
  -- No further self-scoping — 'qa_manager' (Deputy Manager) has always
  -- been this system's unrestricted role (CLAUDE.md §2), never a
  -- My-View/Team-View toggle the way 'qa_auditor' gets elsewhere.

  select w.w_ts3p_target, w.w_zero_seller_coaching, w.w_pip_coaching, w.w_reaudit_completion, w.eligibility_floor
    into v_w_ts3p, v_w_zero, v_w_pip, v_w_reaudit, v_floor
    from dm_scorecard_weights w where w.effective_to is null;

  v_ts3p := dm_ts3p_target_achievement(p_dm_id, p_month);
  v_zero := dm_coaching_component(p_dm_id, 'zero_seller', v_month_start, v_month_end);
  v_pip := dm_coaching_component(p_dm_id, 'pip', v_month_start, v_month_end);
  v_reaudit := dm_reaudit_completion_component(p_dm_id, v_month_start, v_month_end);

  v_total := (
    select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
    from (values
      (v_w_ts3p, v_ts3p), (v_w_zero, v_zero), (v_w_pip, v_pip), (v_w_reaudit, v_reaudit)
    ) as x(w, v)
    where x.v is not null
  );

  return query
  select u.id, u.name, p_month,
         v_ts3p, v_zero, v_pip, v_reaudit,
         v_total, v_floor,
         (v_total is not null and v_total >= v_floor)
    from users u where u.id = p_dm_id;
end;
$function$;
revoke all on function qa_dm_eligibility_score(uuid, date) from public;
grant execute on function qa_dm_eligibility_score(uuid, date) to authenticated;

-- Payout — per-agent tiered share (reusing the Sales Coach program's
-- own payout_rate_l2_pct/_l3_pct, qa_incentive_settings) plus the
-- Deputy Manager's own $3/agent underperformer deduction, summed
-- across the owned team(s)' agents, calendar-month-native (no
-- weekly reconciliation needed, per the doc).
create or replace function qa_dm_payout(p_dm_id uuid, p_month date)
returns table(
  dm_id uuid, dm_name text, month date,
  total_revenue_usd numeric, tier_earnings_usd numeric, underperformer_count int, deduction_usd numeric,
  net_payout_usd numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_teams text[] := dm_owned_teams(p_dm_id, p_month::timestamptz);
  v_month_start date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_rate_l2 numeric; v_rate_l3 numeric; v_deduction numeric;
  v_week date;
  v_agent record;
  v_actual numeric; v_target numeric; v_floor_sum numeric;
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

  select s.payout_rate_l2_pct, s.payout_rate_l3_pct into v_rate_l2, v_rate_l3
    from qa_incentive_settings s where s.effective_to is null;
  select d.underperformer_deduction_usd into v_deduction
    from dm_payout_settings d where d.effective_to is null;

  for v_agent in
    select u.id, u.employment_stage, u.joining_date, u.team_name
    from users u
    where u.role = 'agent' and u.is_active and u.employment_stage in ('ojt', 'active')
      and u.team_name = any(v_teams)
  loop
    v_actual := coalesce(agent_revenue_usd(v_agent.id, v_month_start::timestamptz, v_month_end::timestamptz), 0);
    v_target := 0;
    v_floor_sum := 0;
    for v_week in
      select distinct sales_week_start(d::date)
        from generate_series(v_month_start - 6, v_month_end - 1, interval '1 day') d
    loop
      -- majority-of-7-days rule: only count a week toward this month if
      -- 4+ of its 7 days fall inside [v_month_start, v_month_end).
      if (select count(*) from generate_series(v_week, v_week + 6, interval '1 day') d
           where d::date >= v_month_start and d::date < v_month_end) >= 4 then
        v_target := v_target + coalesce(revenue_target_for(
          v_agent.employment_stage = 'ojt',
          vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_week),
          v_agent.team_name, v_week
        ), 0);
        v_floor_sum := v_floor_sum + coalesce(qa_underperformer_weekly_threshold(
          vintage_label_for_week(v_agent.employment_stage, v_agent.joining_date, v_week), v_week
        ), 0);
      end if;
    end loop;

    v_total_revenue := v_total_revenue + v_actual;

    if v_target > 0 then
      if v_actual / v_target * 100 >= 100 then
        v_tier_earnings := v_tier_earnings + v_actual * v_rate_l3 / 100;
      elsif v_actual / v_target * 100 >= 75 then
        v_tier_earnings := v_tier_earnings + v_actual * v_rate_l2 / 100;
      end if;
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
revoke all on function qa_dm_payout(uuid, date) from public;
grant execute on function qa_dm_payout(uuid, date) to authenticated;

-- ============================================================
-- STILL TO BUILD AFTER THIS SCHEMA IS CONFIRMED + APPLIED
-- (application/UI, not SQL — staged separately, same discipline
-- as every other feature in this codebase):
--   1. The re-audit queue + review screen (dm_assign_reaudit(),
--      the ordinary scorecard for scoring it, the check_mode
--      side-effect guards listed in section 4 above).
--   2. The coaching-session log screen (dm_log_coaching_session(),
--      dm_set_coaching_session_status()) — pick an agent, a type,
--      a date; mark completed/cancelled.
--   3. A "Deputy Manager Scorecard" report page calling
--      qa_dm_eligibility_score() / qa_dm_payout(), mirroring
--      /reports/qa-auditor-ranking's shape.
--   4. Admin screens for dm_scorecard_weights / dm_payout_settings /
--      dm_channel_ownership (the last one only matters once there's
--      a second Deputy Manager).
--   5. Jamil's own decision on widening pip_policies.scoped_teams
--      to include TS3P (an existing admin action, not new code).
-- ============================================================

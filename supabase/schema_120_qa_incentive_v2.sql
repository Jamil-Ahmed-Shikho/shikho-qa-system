-- ============================================================
-- SHIKHO QA SYSTEM — QA Auditor Incentive Program v2 (2026-11-26)
-- Jamil's confirmed decisions, Round 3 of the incentive analysis
-- (docs: "QA Auditor Incentive Program — Analysis", Decisions 1-6):
--   1. Eligibility floor = 70%. Weights went through several rounds of
--      real backtesting before landing on the FINAL set — 20/20/20/25/15
--      (Audit / Coaching / Sales Growth / New-Joiner Growth /
--      Zero-Seller Recovery), Agent Recovery% and Vintage Target% both
--      at 0 — confirmed by Jamil directly against the real distribution
--      at each step, never guessed:
--        - Agent Recovery% is structurally near-unachievable inside a
--          single sales week — RYG is a ROLLING 4-WEEK figure
--          (schema_026/037), so moving an agent from Red/Yellow to Green
--          within one week is almost never mathematically possible:
--          across 16 real weeks it averaged 4.7% and never once hit
--          100%. Dropped to weight 0 — still computed and shown as a
--          reference column (agent_recovery_pct), exactly like PIP
--          Recovery% already is — never destroyed, just never weighted.
--        - The 20%-growth-for-100%-score banding was checked against
--          dropping to 10% and rejected: 37.5% of all real auditor-weeks
--          already clear 10% sales growth and 46.3% clear it on
--          new-joiner growth, so a 10% ceiling would make the metric
--          saturate at 100% so often it stops differentiating real
--          performance. Kept at 20% for both.
--        - Sales Growth% and New-Joiner Growth% correlate at 0.72 across
--          the same real data, but dropping either one made the topper's
--          real score WORSE, not better — both kept, each pulling real,
--          distinct weight.
--        - Three final candidate weight sets — 20/15/25/18/22,
--          equal 20/20/20/20/20, and this final 20/20/20/25/15 — were
--          all backtested against the same real 16 weeks and landed
--          within ~2 points of each other (74.5-76.6% average topper,
--          identically 12/16 weeks clearing the 70% floor): the choice
--          between them is cosmetic, not substantive, on this data.
--      Net effect of the whole process, backtested: the weekly topper's
--      average rises from 69.5% (the original, pre-Round-3 weights) to
--      75.2%, and weeks where someone clears the 70% floor rise from
--      10/16 to 12/16 — real, not cosmetic, since every input is still
--      the exact same historical data, only reweighted. One separate,
--      real finding that held across every weight set tried: Shahrin
--      Ahammad's own ceiling never crossed 70% in any of them (64-69.5%
--      depending on the set) — a fact about her actual weekly numbers
--      over this period, not a weighting artifact.
--   2. Vintage Target % — DROPPED from scoring entirely (weight 0,
--      column removed from the function's own output — redundant once
--      New-Joiner Growth% exists, per Jamil's own "kind of similar"
--      call, Decision 3). PIP stays excluded exactly as before
--      (schema_093) — computed, never weighted.
--   3. New-Joiner Growth % — same week-over-week revenue-growth
--      calculation and 0%-at-decline/100%-at-+20% banding as the main
--      Sales Growth%, but scoped only to agents currently in the
--      1st Month (0-29d) or 1-3 Months (30-89d) vintage slabs.
--   4. Coaching % — the weekly target now scales DOWN to an auditor's
--      own agent count when they have fewer agents than the flat
--      weekly target (qa_coaching_targets) — so a small-portfolio
--      auditor (e.g. Musa, 18-24 agents vs. the flat 40) is never held
--      to a structurally-impossible number.
--   5. One-winner-per-week eligibility (qa_incentive_winner()): the
--      highest BLENDED score (see below) among everyone >= the floor
--      wins; ties broken straight down the weight table, heaviest
--      metric first — New-Joiner Growth% (25), then Sales Growth% (20),
--      then Audit% (20), then Coaching% (20), then Zero-Seller
--      Recovery% (15) — never by name except as an unreachable-in-
--      practice last resort (every one of the five metrics matching
--      exactly). Corrected 2026-11-26 on Jamil's own feedback — the
--      first draft broke ties by Sales Growth% before New-Joiner
--      Growth%, backwards from the weight order.
--   6. Trainer scoring (qa_trainer_score()) — a SEPARATE, generic
--      function (works for anyone with trainer_id trainees, not
--      hardcoded to Sabiha): Certification Ratio 40%, OJT Revenue
--      Achievement 40%, Discontinuation Rate 20% (inverted — a LOWER
--      discontinuation rate scores HIGHER, consistent with every other
--      "higher is better" metric here). A discontinued trainee's
--      revenue target stops the moment they're marked discontinued
--      (their CURRENT employment_stage simply no longer qualifies them
--      as an active OJT/re-training target — not a retroactive rewrite
--      of weeks they were genuinely still in training, same "never
--      rewrite a frozen period" convention used everywhere else in this
--      system, §6.2/§9). The $/week OJT revenue target is editable
--      (qa_trainer_ojt_revenue_target, versioned, seeded at $50/week
--      per Jamil's own figure) — never hard-coded.
--   7. Dual-role blending (Musa) — generic, not hardcoded by name:
--      inside qa_auditor_ranking(), ANY auditor who also has trainer_id
--      trainees with real activity in the period (a concluded outcome,
--      or at least one currently-OJT/re-training trainee) gets
--      final_score = (qa_score + trainer_score) / 2. An auditor with no
--      such activity that week (Musa, today — his 3 trainees are all
--      already certified, none live in OJT right now) scores on the QA
--      side alone, exactly as Jamil specified. Sabiha (pure trainer, no
--      QA audits/coaching of her own) is NEVER blended into this
--      ranking at all — "don't match trainer with QA" — she shows up
--      only in qa_trainer_score(), a separate report section.
-- ============================================================

-- ---- 1. Weights: add the new-joiner-growth column, supersede the
--         current row (never edited in place — same pattern as every
--         other versioned policy table in this system).
alter table qa_impact_weights add column if not exists w_new_joiner_growth numeric;

update qa_impact_weights set effective_to = now() where effective_to is null;

insert into qa_impact_weights
  (w_audit, w_coaching, w_sales_growth, w_vintage_target, w_agent_recovery, w_zero_seller, w_new_joiner_growth, created_by)
values
  (20, 20, 20, 0, 0, 15, 25, null);
-- sums to 100 (20+20+20+0+0+15+25). FINAL, confirmed by Jamil 2026-11-26.
-- w_vintage_target AND w_agent_recovery kept at 0, not dropped — same
-- "computed and shown, never weighted" treatment this system already
-- gives PIP Recovery% (schema_093): Agent Recovery% still appears as a
-- reference column (agent_recovery_pct in the function's own output), it
-- simply no longer feeds total_score. Backed by the real 16-week
-- backtest: Agent Recovery% averaged 4.7% and never once hit 100% in
-- that data (RYG is a rolling 4-week figure, so Red/Yellow -> Green
-- inside one sales week is almost never achievable). This exact weight
-- set (20/20/20/25/15) was checked against two other reasonable sets
-- (20/15/25/18/22 and equal 20/20/20/20/20) and all three land within ~2
-- points of each other on the real 16-week topper average (74.5-76.6%)
-- and identically at 12/16 weeks clearing the 70% floor — the choice
-- between them is cosmetic, not substantive, on this real data.

-- ---- 2. Trainer scoring settings (versioned, admin-editable).
--         Corrected 2026-11-29 on Jamil's own clarification: the target
--         is a FLAT amount per eligible trainee for their whole OJT
--         period (6 days or 9 with re-training — same number either
--         way), never a per-day or per-week prorated figure. Column
--         renamed from weekly_target_usd to per_trainee_target_usd to
--         match (this file was never applied live, so renaming costs
--         nothing — no migration history to preserve).
create table if not exists qa_trainer_ojt_revenue_target (
  id uuid primary key default gen_random_uuid(),
  per_trainee_target_usd numeric not null default 50,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);
insert into qa_trainer_ojt_revenue_target (per_trainee_target_usd, created_by)
  select 50, null where not exists (select 1 from qa_trainer_ojt_revenue_target where effective_to is null);

create table if not exists qa_trainer_weights (
  id uuid primary key default gen_random_uuid(),
  w_certification numeric not null,
  w_revenue numeric not null,
  w_discontinuation numeric not null,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);
insert into qa_trainer_weights (w_certification, w_revenue, w_discontinuation, created_by)
  select 40, 40, 20, null where not exists (select 1 from qa_trainer_weights where effective_to is null);

-- ---- 3. Incentive mechanics settings (eligibility floor, revenue-share
--         rates). Versioned like everything else — a later change to
--         any of these never rewrites a week that already paid out.
create table if not exists qa_incentive_settings (
  id uuid primary key default gen_random_uuid(),
  eligibility_floor numeric not null default 70,
  auditor_revenue_share_pct numeric not null default 0.1,
  -- Started at 3%, backtested against real cohort revenue (not the
  -- earlier, much larger "whole pipeline" base) and brought down to 1%
  -- (confirmed by Jamil, 2026-11-29) — 3% against real per-cohort
  -- revenue produced payouts well above the QA auditor's own typical
  -- ৳600-2,000 range; 1% landed much closer (avg ৳1,572/eligible cohort
  -- in the backtest at the time, before the cohort-attribution rules
  -- were finalized). Still an admin-editable rate, not fixed in code.
  trainer_revenue_share_pct numeric not null default 1,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);
insert into qa_incentive_settings (created_by)
  select null where not exists (select 1 from qa_incentive_settings where effective_to is null);

-- ---- 3a. Payout mechanics v2, confirmed by Jamil 2026-12-04 — the flat
--          auditor_revenue_share_pct above is now UNUSED by the payout
--          function (kept, not dropped, as a harmless legacy column — no
--          caller reads it going forward): the payout is now a per-agent
--          TIERED share, not one flat % of a Sales Coach's whole coached
--          revenue. Confirmed: 0% below 75% of an agent's own target,
--          0.5% at 75-99%, 1% at 100%+ (payout_rate_l2_pct / _l3_pct);
--          underperformer deduction $2 per agent (underperformer_deduction_usd),
--          where "underperformer" is its own separate, absolute-dollar,
--          per-vintage weekly threshold (qa_underperformer_thresholds
--          below) — NOT a % of that agent's own target, the same
--          structure already used by the Team Lead/Manager incentive
--          table's own "Underperformer Below" column.
alter table qa_incentive_settings add column if not exists payout_rate_l2_pct numeric;
alter table qa_incentive_settings add column if not exists payout_rate_l3_pct numeric;
alter table qa_incentive_settings add column if not exists underperformer_deduction_usd numeric;

update qa_incentive_settings set effective_to = now() where effective_to is null;
insert into qa_incentive_settings
  (eligibility_floor, auditor_revenue_share_pct, trainer_revenue_share_pct, payout_rate_l2_pct, payout_rate_l3_pct, underperformer_deduction_usd, created_by)
values
  (70, 0.1, 1, 0.5, 1, 2, null);

-- ---- 3a-ii. Underperformer threshold — a flat weekly $ amount PER
--             VINTAGE, confirmed by Jamil 2026-12-04 from his own monthly
--             figures (his own Team Lead/Manager incentive table's
--             "Underperformer Below" column, divided by 4 for the
--             weekly figure the sales week actually runs on): 1st Month
--             $100/wk, 1-3 Months $125, 3-6 Months $162.50, 6-9 Months
--             $187.50, 9-12 Months $225, 1 Year Plus $250. Versioned as a
--             WHOLE SET (same "supersede together, never edit one row in
--             place" pattern as vintage_slabs/status_thresholds) — a
--             later change to one vintage's amount should go through
--             set_qa_underperformer_thresholds() with the full set, not a
--             direct update to a single row, so a partial edit can never
--             leave the set in a mixed old/new state.
create table if not exists qa_underperformer_thresholds (
  id uuid primary key default gen_random_uuid(),
  vintage_label text not null,
  monthly_threshold_usd numeric not null,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references users(id)
);

insert into qa_underperformer_thresholds (vintage_label, monthly_threshold_usd, created_by)
select v.label, v.amt, null
from (values
  ('1st Month', 400),
  ('1-3 Months', 500),
  ('3-6 Months', 650),
  ('6-9 Months', 750),
  ('9-12 Months', 900),
  ('1 Year Plus', 1000)
) as v(label, amt)
where not exists (select 1 from qa_underperformer_thresholds where effective_to is null);

-- Weekly figure is always the stored monthly amount ÷ 4, computed at
-- lookup time (not stored pre-divided) so the ÷4 convention is visible
-- and can't silently drift from what's actually stored.
create or replace function qa_underperformer_weekly_threshold(p_label text, p_week date)
returns numeric
language sql
stable
set search_path = public
as $$
  select t.monthly_threshold_usd / 4
    from qa_underperformer_thresholds t
   where t.vintage_label = p_label
     and t.effective_from <= p_week
     and (t.effective_to is null or t.effective_to > p_week)
   order by t.effective_from desc
   limit 1
$$;
revoke all on function qa_underperformer_weekly_threshold(text, date) from public;
grant execute on function qa_underperformer_weekly_threshold(text, date) to authenticated, service_role;

create or replace function set_qa_underperformer_thresholds(p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or QA Manager can set underperformer thresholds.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'Provide at least one vintage threshold.';
  end if;

  update qa_underperformer_thresholds set effective_to = now() where effective_to is null;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    insert into qa_underperformer_thresholds (vintage_label, monthly_threshold_usd, effective_from, created_by)
    values (v_row->>'vintage_label', (v_row->>'monthly_threshold_usd')::numeric, now(), current_app_user_id());
  end loop;
end;
$$;
revoke all on function set_qa_underperformer_thresholds(jsonb) from public;
grant execute on function set_qa_underperformer_thresholds(jsonb) to authenticated;

-- ---- 3b. set_qa_impact_weights() — gains a 7th argument (new-joiner
--          growth). The old 6-argument function is dropped first (§14 —
--          a signature change, not just a body change). The admin form
--          keeps every one of the 7 fields editable, including the two
--          now at weight 0 (Vintage Target, Agent Recovery) — "if we
--          want to add again should be able to return back" (Jamil,
--          2026-11-26): raising either one's weight above 0 brings it
--          straight back into the Total Score and back onto the report
--          table, no code change needed either time.
drop function if exists set_qa_impact_weights(numeric, numeric, numeric, numeric, numeric, numeric);

create or replace function set_qa_impact_weights(
  p_audit numeric, p_coaching numeric, p_sales_growth numeric,
  p_vintage_target numeric, p_agent_recovery numeric, p_zero_seller numeric, p_new_joiner_growth numeric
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
    raise exception 'Only a Super Admin or QA Manager can set the Impact Report weights.';
  end if;
  v_sum := coalesce(p_audit, 0) + coalesce(p_coaching, 0) + coalesce(p_sales_growth, 0)
         + coalesce(p_vintage_target, 0) + coalesce(p_agent_recovery, 0) + coalesce(p_zero_seller, 0)
         + coalesce(p_new_joiner_growth, 0);
  if abs(v_sum - 100) > 0.01 then
    raise exception 'The seven weights must add up to 100 (got %).', v_sum;
  end if;

  update qa_impact_weights set effective_to = now() where effective_to is null;

  insert into qa_impact_weights
    (w_audit, w_coaching, w_sales_growth, w_vintage_target, w_agent_recovery, w_zero_seller, w_new_joiner_growth, effective_from, created_by)
  values
    (p_audit, p_coaching, p_sales_growth, p_vintage_target, p_agent_recovery, p_zero_seller, p_new_joiner_growth, now(), current_app_user_id())
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function set_qa_impact_weights(numeric, numeric, numeric, numeric, numeric, numeric, numeric) from public;
grant execute on function set_qa_impact_weights(numeric, numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

-- ---- 3c. qa_trainer_cohort_raw() — the shared, cohort-based Trainer
--          calculation engine (rebuilt 2026-11-29 to match every rule
--          confirmed in the analysis doc — this replaces the earlier,
--          day-prorated, live-snapshot version entirely). An internal
--          helper, NOT granted to any signed-in role (revoked from
--          public below) — it does no role check of its own, since it
--          is only ever called from inside another SECURITY DEFINER
--          function (qa_trainer_score() and qa_auditor_ranking(), both
--          below) that already enforces who may see what. Calling it
--          directly from the outside is not possible for a signed-in
--          user; granting it directly would skip both callers' checks.
--
--   A "cohort" = everyone who started OJT on the same date under the
--   same trainer. One row per (trainer, cohort_start) whose
--   ojt_start_date falls in [p_from, p_to).
--
--   Eligibility (did they finish the 6-day initial OJT): a trainee is
--   eligible unless their OWN history shows a transition straight from
--   'ojt' to 'discontinued' — reaching 're_training' (or certifying /
--   not-certifying directly) both prove they finished the 6 days,
--   whatever happens afterward.
--
--   Resolution date (how far to count revenue): their `joining_date`
--   if certified (the exact field already captured at certification —
--   any sale on or after it is regular-team revenue, not OJT, no
--   matter how long OJT genuinely took); the `not_certified` or
--   `discontinued` transition's own timestamp otherwise. No day cap
--   anywhere — just "start of OJT" to "whenever it actually ended".
--
--   Target: a flat $50 per eligible trainee (per_trainee_target_usd,
--   editable) — the same number whether their OJT took 6 days or 9+
--   with re-training. Never prorated by days.
--
--   A cohort with any trainee still in 'ojt'/'re_training' is
--   unresolved_total > 0 — callers must treat it as not yet scoreable
--   (no score, no eligibility, no payout) until every trainee in it has
--   reached a final state, per Jamil's own confirmed Option B: a
--   cohort's result stays with the trainer who ran it and the week it
--   started, even if that means the payout lands a few days late.
create or replace function qa_trainer_cohort_raw(p_from timestamptz, p_to timestamptz)
returns table(
  trainer_id uuid, cohort_start date,
  trainees_total int, eligible_total int, unresolved_total int,
  certified int, not_certified int, discontinued int,
  revenue_actual_usd numeric, revenue_target_usd numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_per_trainee_target numeric;
begin
  select t.per_trainee_target_usd into v_per_trainee_target
    from qa_trainer_ojt_revenue_target t where t.effective_to is null;

  return query
  with trainees as (
    select u.id, u.trainer_id, u.ojt_start_date, u.employment_stage, u.joining_date
    from users u
    where u.role = 'agent' and u.trainer_id is not null and u.ojt_start_date is not null
      and u.ojt_start_date >= p_from::date and u.ojt_start_date < p_to::date
  ),
  classified as (
    select
      t.id, t.trainer_id, t.ojt_start_date, t.employment_stage,
      not exists (
        select 1 from ojt_status_history h
        where h.agent_id = t.id and h.from_stage = 'ojt' and h.to_stage = 'discontinued'
      ) as eligible,
      case
        when t.employment_stage = 'active' and t.joining_date is not null then t.joining_date::timestamptz
        when t.employment_stage = 'not_certified' then (
          select max(h.changed_at) from ojt_status_history h where h.agent_id = t.id and h.to_stage = 'not_certified'
        )
        when t.employment_stage = 'discontinued' then (
          select max(h.changed_at) from ojt_status_history h where h.agent_id = t.id and h.to_stage = 'discontinued'
        )
        else null
      end as resolution_at
    from trainees t
  ),
  per_trainee as (
    select
      c.*,
      (c.employment_stage in ('ojt', 're_training')) as unresolved,
      case when c.eligible and c.resolution_at is not null
        then agent_revenue_usd(c.id, (c.ojt_start_date::timestamp at time zone 'Asia/Dhaka'), c.resolution_at)
        else null
      end as actual_rev
    from classified c
  )
  select
    pt.trainer_id, pt.ojt_start_date,
    count(*)::int,
    count(*) filter (where pt.eligible)::int,
    count(*) filter (where pt.unresolved)::int,
    count(*) filter (where pt.employment_stage = 'active' and pt.resolution_at is not null)::int,
    count(*) filter (where pt.employment_stage = 'not_certified')::int,
    count(*) filter (where pt.employment_stage = 'discontinued')::int,
    sum(pt.actual_rev) filter (where pt.eligible),
    (count(*) filter (where pt.eligible) * v_per_trainee_target)
  from per_trainee pt
  group by pt.trainer_id, pt.ojt_start_date;
end;
$function$;

revoke all on function qa_trainer_cohort_raw(timestamptz, timestamptz) from public;

-- ---- 4. qa_auditor_ranking() — rebuilt a second time (2026-12-01), on the
--         Line Manager's four confirmed decisions (via Jamil):
--           (i) Declines now mirror the +20%-for-100% scale instead of
--               flooring at 0: -20% (or worse) scores -100, linear in
--               between, 0% still scores 0. A -2% week and a -60% week
--               no longer score identically — severity now pulls the
--               weighted total down by more, not just the same flat 0.
--               Applies to BOTH Sales Growth% and New-Joiner Growth%'s
--               SCORE contribution only — the plain displayed
--               sales_growth_pct / new_joiner_growth_pct columns stay the
--               real, unbanded % change, same as before.
--           (ii) The +20% ceiling itself is KEPT, not moved — confirmed
--               by Jamil after reviewing the real distribution (100 real
--               auditor-weeks, captured 2026-12-01): % of weeks scoring
--               a full 100 at each candidate ceiling —
--                 10%: 38% (Sales Growth) / 45% (New-Joiner Growth) —
--                      already checked and rejected once as too easy.
--                 20%: 25% / 39% — the ceiling actually in force.
--                 30%: 20% / 30%.
--                 40%: 17% / 24% — a real stretch target.
--               Median real growth was +4% (Sales) / +4.5% (New-
--               Joiner); 44%/47% of weeks were an outright decline.
--               20% sits past the median and well into the top third of
--               real outcomes — a perfect score is earned, not handed
--               out for an ordinary week, while still being reachable
--               often enough (roughly 1 week in 3-4) to matter as a real
--               incentive, not a lottery.
--           (iii) Attribution — the GROWTH SCORE (Sales Growth% /
--               New-Joiner Growth%, and the revenue figures they're
--               computed from) is now scoped to agents the auditor
--               actually AUDITED OR COACHED that week (engaged_agents
--               below), not their full assigned portfolio.
--           (iv) The BONUS PAYOUT'S revenue base is scoped even tighter
--               — agents the auditor actually COACHED (a completed
--               briefing) that week ONLY, regardless of whether the
--               agent was also audited — per the Line Manager's own
--               split: "for a growth score... Audited OR coached...
--               but for bonus amount calculation only the revenue whom
--               they coached can be calculated." This is a SEPARATE
--               column (coached_revenue_usd) from the growth-score
--               revenue figures; qa_incentive_payouts() (below) uses
--               THIS one, not revenue_now_usd, for the actual ৳ amount.
--         The OUT column set changes again (engaged/coached agent
--         counts and coached_revenue_usd added), so the old function is
--         dropped first (§14 — create-or-replace alone would silently
--         create an ambiguous overload if the signature ever drifted,
--         and here the RETURNS TABLE shape itself changes, which
--         create-or-replace flatly refuses anyway).
-- ---- 3d. qa_coached_agent_revenue() — shared helper, confirmed by Jamil
--          2026-12-04: Growth% and New-Joiner Growth% are now SEGREGATED
--          (an agent's revenue counts in exactly one of the two, never
--          both — a new joiner no longer also counts toward the general
--          Growth% bucket) and ATTAINMENT-based (how much of each
--          coached agent's own weekly revenue target they actually hit,
--          not week-over-week swings). Both qa_auditor_ranking() (the
--          SCORE) and qa_incentive_payouts() (the per-agent tiered ৳
--          amount) need the identical per-coached-agent (target, actual,
--          vintage, new-joiner-or-not) breakdown, so it lives here once
--          rather than being computed twice. Internal only — not granted
--          to any signed-in role (revoked below), the same "called only
--          from inside another SECURITY DEFINER function" shape as
--          qa_trainer_cohort_raw() above.
create or replace function qa_coached_agent_revenue(p_from timestamptz, p_to timestamptz)
returns table(
  auditor_id uuid, agent_id uuid, vintage_label text, is_nj boolean,
  actual_usd numeric, target_usd numeric
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with agents as (
    select a.id as agent_id, a.quality_auditor_id, a.team_name, a.employment_stage, a.joining_date
    from users a
    where a.role = 'agent' and a.quality_auditor_id is not null and a.is_active
      and a.employment_stage in ('ojt', 'active')
  ),
  coached as (
    select distinct ag.agent_id, ag.quality_auditor_id, ag.team_name, ag.employment_stage, ag.joining_date
    from agents ag
    where exists (
      select 1 from briefings b
      where b.agent_id = ag.agent_id and b.conducted_by = ag.quality_auditor_id
        and b.status = 'completed' and b.scheduled_at >= p_from and b.scheduled_at < p_to
    )
  ),
  resolved as (
    select
      c.quality_auditor_id as auditor_id,
      c.agent_id,
      vintage_label_for_week(c.employment_stage, c.joining_date, p_from::date) as vintage_label,
      agent_revenue_usd(c.agent_id, p_from, p_to) as actual_usd,
      revenue_target_for(
        c.employment_stage = 'ojt',
        vintage_label_for_week(c.employment_stage, c.joining_date, p_from::date),
        c.team_name, p_from::date
      ) as target_usd
    from coached c
  )
  select
    r.auditor_id, r.agent_id, r.vintage_label,
    r.vintage_label in ('1st Month', '1-3 Months') as is_nj,
    r.actual_usd, r.target_usd
  from resolved r
$function$;
revoke all on function qa_coached_agent_revenue(timestamptz, timestamptz) from public;

drop function if exists qa_auditor_ranking(timestamptz, timestamptz, text);

create or replace function qa_auditor_ranking(p_from timestamptz, p_to timestamptz, p_view text default 'team')
returns table(
  auditor_id uuid, auditor_name text, agents_assigned integer,
  audits_done integer, audit_target integer, audit_pct numeric,
  coaching_completed integer, coaching_scheduled integer, coaching_target_total integer, coaching_pct numeric,
  engaged_agent_count integer, coached_agent_count integer,
  sales_growth_pct numeric, revenue_now_usd numeric, revenue_prior_usd numeric,
  new_joiner_count integer, new_joiner_growth_pct numeric, nj_revenue_now_usd numeric, nj_revenue_prior_usd numeric,
  coached_revenue_usd numeric,
  agent_recovery_pct numeric,
  zero_seller_recovery_pct numeric, zero_seller_was_count integer, zero_seller_recovered_count integer,
  pip_recovery_pct numeric, pip_concluded_this_month integer,
  qa_score numeric, has_trainer_activity boolean, trainer_score numeric, total_score numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_me uuid := current_app_user_id();
  v_prior_from timestamptz;
  v_weeks numeric;
  v_coaching_weekly_target int;
  v_w_audit numeric; v_w_coaching numeric; v_w_growth numeric;
  v_w_nj numeric; v_w_recovery numeric; v_w_zero numeric;
  v_w_cert numeric; v_w_trainer_rev numeric; v_w_discontinuation numeric;
  v_month_start timestamptz; v_month_end timestamptz;
begin
  if v_role not in ('super_admin', 'qa_manager', 'qa_auditor') then
    return;
  end if;
  if p_to <= p_from then
    raise exception 'The period''s end must be after its start.';
  end if;
  if p_view not in ('mine', 'team') then
    raise exception 'Choose My view or Team view.';
  end if;

  v_prior_from := p_from - (p_to - p_from);
  v_weeks := greatest(1, extract(epoch from (p_to - p_from)) / (7 * 24 * 3600));

  select t.weekly_target into v_coaching_weekly_target from qa_coaching_targets t where t.effective_to is null;
  select w.w_audit, w.w_coaching, w.w_sales_growth, w.w_new_joiner_growth, w.w_agent_recovery, w.w_zero_seller
    into v_w_audit, v_w_coaching, v_w_growth, v_w_nj, v_w_recovery, v_w_zero
    from qa_impact_weights w where w.effective_to is null;
  select tw.w_certification, tw.w_revenue, tw.w_discontinuation
    into v_w_cert, v_w_trainer_rev, v_w_discontinuation
    from qa_trainer_weights tw where tw.effective_to is null;

  v_month_start := date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  v_month_end := (date_trunc('month', now() at time zone 'Asia/Dhaka') + interval '1 month') at time zone 'Asia/Dhaka';

  return query
  with auditors as (
    select u.id, u.name from users u where u.role = 'qa_auditor' and u.is_active
      and (v_role <> 'qa_auditor' or p_view = 'team' or u.id = v_me)
  ),
  agents as (
    select a.id as agent_id, a.quality_auditor_id
    from users a
    where a.role = 'agent' and a.quality_auditor_id is not null
      and a.is_active and a.employment_stage in ('ojt', 'active')
      and (
        (a.employment_stage = 'active' and (a.joining_date is null or a.joining_date < p_to::date))
        or (a.employment_stage = 'ojt' and (a.ojt_start_date is null or a.ojt_start_date < p_to::date))
      )
  ),
  agent_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from agents ag group by ag.quality_auditor_id
  ),
  audit_counts as (
    select ad.auditor_id, count(*)::int as n
    from audits ad
    where ad.status = 'submitted' and ad.check_mode = 'audit' and ad.submitted_at >= p_from and ad.submitted_at < p_to
    group by ad.auditor_id
  ),
  audit_targets as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(t.final_target), 0)::int as target
    from agent_weekly_audit_target t
    join agents ag on ag.agent_id = t.agent_id
    where t.week_start >= p_from::date and t.week_start < p_to::date
    group by ag.quality_auditor_id
  ),
  coaching_counts as (
    select b.conducted_by as auditor_id,
           count(*) filter (where b.status = 'completed')::int as completed,
           count(*) filter (where b.status <> 'cancelled')::int as scheduled
    from briefings b
    where b.scheduled_at >= p_from and b.scheduled_at < p_to
    group by b.conducted_by
  ),
  -- Attribution (Line Manager decision iii, 2026-12-01): did THIS auditor personally
  -- audit or coach THIS agent in THIS period — not merely "is the agent on their
  -- portfolio". engaged_agents (audited OR coached) feeds the growth SCORE;
  -- coached_agents (coached only, a strict subset) feeds the PAYOUT revenue base below.
  engaged_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from agents ag
    where exists (
        select 1 from audits ad
        where ad.agent_id = ag.agent_id and ad.auditor_id = ag.quality_auditor_id
          and ad.status = 'submitted' and ad.check_mode = 'audit'
          and ad.submitted_at >= p_from and ad.submitted_at < p_to
      )
      or exists (
        select 1 from briefings b
        where b.agent_id = ag.agent_id and b.conducted_by = ag.quality_auditor_id
          and b.status = 'completed'
          and b.scheduled_at >= p_from and b.scheduled_at < p_to
      )
  ),
  coached_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from agents ag
    where exists (
        select 1 from briefings b
        where b.agent_id = ag.agent_id and b.conducted_by = ag.quality_auditor_id
          and b.status = 'completed'
          and b.scheduled_at >= p_from and b.scheduled_at < p_to
      )
  ),
  engagement_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from engaged_agents ag group by ag.quality_auditor_id
  ),
  coached_counts as (
    select ag.quality_auditor_id as auditor_id, count(*)::int as n from coached_agents ag group by ag.quality_auditor_id
  ),
  -- Growth% / New-Joiner Growth% (confirmed 2026-12-04): attainment-based
  -- (sum of actual revenue ÷ sum of target revenue, across coached agents
  -- with a resolvable target), SEGREGATED so an agent's revenue counts
  -- toward exactly one of the two, never both. See qa_coached_agent_revenue().
  car as (
    select * from qa_coached_agent_revenue(p_from, p_to)
  ),
  growth_sums as (
    select
      c.auditor_id,
      sum(c.actual_usd) filter (where not c.is_nj) as nonnj_actual,
      sum(c.target_usd) filter (where not c.is_nj) as nonnj_target,
      sum(c.actual_usd) filter (where c.is_nj) as nj_actual,
      sum(c.target_usd) filter (where c.is_nj) as nj_target
    from car c
    where c.target_usd is not null and c.target_usd > 0
    group by c.auditor_id
  ),
  -- revenue_now_usd / revenue_prior_usd / nj_revenue_now_usd / nj_revenue_prior_usd below
  -- are DISPLAY-ONLY now (this/last week's revenue among engaged agents) — since
  -- 2026-12-04 they no longer feed Growth%/New-Joiner Growth%'s SCORE, which is
  -- attainment-based off growth_sums (car) above instead. Kept exactly as before so
  -- any screen already showing "this week vs last week" revenue is unaffected.
  revenue_now as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, p_from, p_to)), 0) as rev
    from engaged_agents ag group by ag.quality_auditor_id
  ),
  revenue_prior as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, v_prior_from, p_from)), 0) as rev
    from engaged_agents ag group by ag.quality_auditor_id
  ),
  -- The bonus PAYOUT'S revenue base — coached agents only, strictly narrower than
  -- engaged_agents above. Current period only; there is no "growth" here, just the
  -- revenue the payout percentage is taken from.
  coached_revenue_now as (
    select ag.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(ag.agent_id, p_from, p_to)), 0) as rev
    from coached_agents ag group by ag.quality_auditor_id
  ),
  new_joiner_agents as (
    select ag.agent_id, ag.quality_auditor_id
    from engaged_agents ag
    join users u on u.id = ag.agent_id
    where u.employment_stage = 'active' and u.joining_date is not null
      and (p_from::date - u.joining_date) between 0 and 89
  ),
  nj_revenue_now as (
    select nj.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(nj.agent_id, p_from, p_to)), 0) as rev,
           count(*)::int as n
    from new_joiner_agents nj group by nj.quality_auditor_id
  ),
  nj_revenue_prior as (
    select nj.quality_auditor_id as auditor_id, coalesce(sum(agent_revenue_usd(nj.agent_id, v_prior_from, p_from)), 0) as rev
    from new_joiner_agents nj group by nj.quality_auditor_id
  ),
  agent_recovery as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as was_red_yellow,
           count(*) filter (where later.status = 'green') as recovered
      from agents ag
      join lateral (
        select s.status from agent_status_log s
        where s.agent_id = ag.agent_id and s.period_end < p_from::date
        order by s.period_end desc limit 1
      ) early on true
      left join lateral (
        select s2.status from agent_status_log s2
        where s2.agent_id = ag.agent_id and s2.period_end < p_to::date
        order by s2.period_end desc limit 1
      ) later on true
      where early.status in ('red', 'yellow')
      group by ag.quality_auditor_id
  ),
  zero_seller as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as was_zero,
           count(*) filter (where later.is_zero_seller is false) as recovered
    from agents ag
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
    where early.is_zero_seller
    group by ag.quality_auditor_id
  ),
  pip_outcomes as (
    select ag.quality_auditor_id as auditor_id,
           count(*) as concluded,
           count(*) filter (where pc.status = 'completed') as recovered
    from pip_candidates pc
    join agents ag on ag.agent_id = pc.agent_id
    where pc.status in ('completed', 'failed') and pc.updated_at >= v_month_start and pc.updated_at < v_month_end
    group by ag.quality_auditor_id
  ),
  -- Trainer side: every auditor's OWN cohorts (trainer_id = the auditor), generic — not
  -- hardcoded to any one person. Reuses the same cohort-based calculation qa_trainer_score()
  -- uses (schema_120, 2026-11-29) via the shared qa_trainer_cohort_raw() helper. A cohort
  -- that hasn't fully resolved yet (someone still mid-OJT/re-training) contributes nothing
  -- to this blend — same "wait for the batch to close" rule as the standalone report.
  -- has_activity is only true when at least one of this auditor's cohorts, started in this
  -- same window, has actually resolved — Jamil's own "if no training data that week, score
  -- on QA only" rule, now expressed at cohort granularity instead of a raw day count.
  trainer_cohorts as (
    select r.* from qa_trainer_cohort_raw(p_from, p_to) r
  ),
  trainer_score_calc as (
    select tc.trainer_id as auditor_id,
           (count(*) filter (where tc.unresolved_total = 0) > 0) as has_activity,
           avg(
             (
               select case when sum(x.w) > 0 then sum(x.w * x.v) / sum(x.w) else null end
               from (values
                 (v_w_cert, case when (tc.certified + tc.not_certified) > 0 then tc.certified::numeric / (tc.certified + tc.not_certified) * 100 else null end),
                 (v_w_trainer_rev, case when tc.revenue_target_usd > 0 then least(100, coalesce(tc.revenue_actual_usd, 0) / tc.revenue_target_usd * 100) else null end),
                 (v_w_discontinuation, case when (tc.certified + tc.not_certified + tc.discontinued) > 0 then 100 - (tc.discontinued::numeric / (tc.certified + tc.not_certified + tc.discontinued) * 100) else null end)
               ) as x(w, v)
               where x.v is not null
             )
           ) filter (where tc.unresolved_total = 0) as trainer_score
    from trainer_cohorts tc
    group by tc.trainer_id
  )
  select
    au.id,
    au.name,
    (select count(*) from agents ag2 where ag2.quality_auditor_id = au.id)::int as agents_assigned,
    coalesce(ac.n, 0) as audits_done,
    coalesce(at_.target, 0) as audit_target,
    case when coalesce(at_.target, 0) > 0 then round(coalesce(ac.n, 0)::numeric / at_.target * 100, 1) else null end as audit_pct,
    coalesce(cc.completed, 0) as coaching_completed,
    coalesce(cc.scheduled, 0) as coaching_scheduled,
    case when v_coaching_weekly_target is not null
         then round(least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks)::int else null end as coaching_target_total,
    case when v_coaching_weekly_target is not null and least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks > 0
         then round(coalesce(cc.completed, 0)::numeric / (least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks) * 100, 1)
         else null end as coaching_pct,
    coalesce(eng.n, 0) as engaged_agent_count,
    coalesce(coa.n, 0) as coached_agent_count,
    case when gs.nonnj_target > 0 then round(least(100, gs.nonnj_actual / gs.nonnj_target * 100), 1) else null end as sales_growth_pct,
    rn.rev as revenue_now_usd,
    rp.rev as revenue_prior_usd,
    coalesce(njn.n, 0) as new_joiner_count,
    case when gs.nj_target > 0 then round(least(100, gs.nj_actual / gs.nj_target * 100), 1) else null end as new_joiner_growth_pct,
    njn.rev as nj_revenue_now_usd,
    njp.rev as nj_revenue_prior_usd,
    crn.rev as coached_revenue_usd,
    case when ar.was_red_yellow > 0 then round(ar.recovered::numeric / ar.was_red_yellow * 100, 1) else null end as agent_recovery_pct,
    case when zs.was_zero > 0 then round(zs.recovered::numeric / zs.was_zero * 100, 1) else null end as zero_seller_recovery_pct,
    zs.was_zero::int as zero_seller_was_count,
    zs.recovered::int as zero_seller_recovered_count,
    case when po.concluded > 0 then round(po.recovered::numeric / po.concluded * 100, 1) else null end as pip_recovery_pct,
    coalesce(po.concluded, 0)::int as pip_concluded_this_month,
    qa.qa_score,
    coalesce(tsc.has_activity, false) as has_trainer_activity,
    tsc.trainer_score,
    case when tsc.has_activity and tsc.trainer_score is not null and qa.qa_score is not null
         then round((qa.qa_score + tsc.trainer_score) / 2, 1)
         else qa.qa_score end as total_score
  from auditors au
  left join agent_counts acnt on acnt.auditor_id = au.id
  left join audit_counts ac on ac.auditor_id = au.id
  left join audit_targets at_ on at_.auditor_id = au.id
  left join coaching_counts cc on cc.auditor_id = au.id
  left join engagement_counts eng on eng.auditor_id = au.id
  left join coached_counts coa on coa.auditor_id = au.id
  left join growth_sums gs on gs.auditor_id = au.id
  left join revenue_now rn on rn.auditor_id = au.id
  left join revenue_prior rp on rp.auditor_id = au.id
  left join nj_revenue_now njn on njn.auditor_id = au.id
  left join nj_revenue_prior njp on njp.auditor_id = au.id
  left join coached_revenue_now crn on crn.auditor_id = au.id
  left join agent_recovery ar on ar.auditor_id = au.id
  left join zero_seller zs on zs.auditor_id = au.id
  left join pip_outcomes po on po.auditor_id = au.id
  left join trainer_score_calc tsc on tsc.auditor_id = au.id
  left join lateral (
    select (
      select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
      from (values
        (v_w_audit, case when coalesce(at_.target, 0) > 0 then least(100, coalesce(ac.n, 0)::numeric / at_.target * 100) else null end),
        (v_w_coaching, case when v_coaching_weekly_target is not null and least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks > 0
             then least(100, coalesce(cc.completed, 0)::numeric / (least(v_coaching_weekly_target, coalesce(acnt.n, 0)) * v_weeks) * 100) else null end),
        -- Attainment-based, segregated (confirmed 2026-12-04 — supersedes the
        -- decline-mirrored week-over-week scale from 2026-12-01): each is
        -- already 0-100 (least(100, ...) at the source), so no mirroring or
        -- banding is needed here — revenue can't go negative the way a WoW %
        -- swing could.
        (v_w_growth, case when gs.nonnj_target > 0 then least(100, gs.nonnj_actual / gs.nonnj_target * 100) else null end),
        (v_w_nj, case when gs.nj_target > 0 then least(100, gs.nj_actual / gs.nj_target * 100) else null end),
        (v_w_recovery, case when ar.was_red_yellow > 0 then ar.recovered::numeric / ar.was_red_yellow * 100 else null end),
        (v_w_zero, case when zs.was_zero > 0 then zs.recovered::numeric / zs.was_zero * 100 else null end)
      ) as x(w, v)
      where x.v is not null
    ) as qa_score
  ) qa on true
  order by au.name;
end;
$function$;

grant execute on function qa_auditor_ranking(timestamptz, timestamptz, text) to authenticated;

-- ---- 5. qa_trainer_score() — the standalone "Trainer's performance"
--         section (never merged into the auditor leaderboard above;
--         Musa's blended score is computed INSIDE qa_auditor_ranking,
--         this function is purely the display/incentive view for
--         trainers themselves, including pure trainers like Sabiha who
--         have no QA row at all). Rebuilt 2026-11-29 on the shared
--         cohort engine, qa_trainer_cohort_raw() — one row per cohort
--         (not per trainer per period), since Jamil's confirmed design
--         scores and pays a batch as its own unit, attributed to the
--         week it started, only once it has fully resolved.
create or replace function qa_trainer_score(p_from timestamptz, p_to timestamptz)
returns table(
  trainer_id uuid, trainer_name text, cohort_start date,
  trainees_total integer, eligible_total integer, unresolved_total integer,
  certified integer, not_certified integer, discontinued integer,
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
    (
      select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
      from (values
        (v_w_cert, case when (r.certified + r.not_certified) > 0 then r.certified::numeric / (r.certified + r.not_certified) * 100 else null end),
        (v_w_rev, case when r.revenue_target_usd > 0 then least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100) else null end),
        (v_w_disc, case when (r.certified + r.not_certified + r.discontinued) > 0 then 100 - (r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100) else null end)
      ) as x(w, v)
      where x.v is not null
    ) as trainer_score,
    (r.unresolved_total = 0 and (
      select case when sum(x.w) > 0 then round(sum(x.w * x.v) / sum(x.w), 1) else null end
      from (values
        (v_w_cert, case when (r.certified + r.not_certified) > 0 then r.certified::numeric / (r.certified + r.not_certified) * 100 else null end),
        (v_w_rev, case when r.revenue_target_usd > 0 then least(100, coalesce(r.revenue_actual_usd, 0) / r.revenue_target_usd * 100) else null end),
        (v_w_disc, case when (r.certified + r.not_certified + r.discontinued) > 0 then 100 - (r.discontinued::numeric / (r.certified + r.not_certified + r.discontinued) * 100) else null end)
      ) as x(w, v)
      where x.v is not null
    ) >= v_floor) as eligible,
    v_floor,
    v_share_pct,
    case when r.unresolved_total = 0 then round(coalesce(r.revenue_actual_usd, 0) * v_bdt_per_usd * v_share_pct / 100, 1) else null end
  from qa_trainer_cohort_raw(p_from, p_to) r
  join users u on u.id = r.trainer_id
  order by r.cohort_start desc, u.name;
end;
$function$;

grant execute on function qa_trainer_score(timestamptz, timestamptz) to authenticated;

-- ---- 6. qa_incentive_payouts() — SUPERSEDES qa_incentive_winner()
--         (2026-12-01, on the Line Manager's explicit instruction: "if
--         multiple people win in a week multiple people can get the
--         incentive"). Nothing in the app yet calls qa_incentive_winner()
--         (grepped before changing this), so it is dropped outright
--         rather than kept alongside a second function.
--
--         EVERY auditor whose total_score clears the eligibility floor
--         is paid that week — not just the single top scorer.
--
--         REWRITTEN 2026-12-04, on Jamil's explicit confirmation (NOT YET
--         APPLIED to the live database — "make the schema ready... but
--         don't push now"): the payout is no longer one flat % of an
--         auditor's whole coached revenue. It is now a PER-AGENT tiered
--         share of exactly that agent's own revenue, decided by how much
--         of THAT agent's own weekly target they hit — below 75%: 0%;
--         75-99%: payout_rate_l2_pct (0.5%); 100%+: payout_rate_l3_pct
--         (1%) — plus a flat underperformer_deduction_usd ($2) per agent
--         who falls under that agent's own vintage's absolute weekly $
--         threshold (qa_underperformer_thresholds — NOT a % of that
--         agent's target; an agent can clear the dollar threshold and
--         still earn 0% if they're short of 75%, and the two checks are
--         independent, exactly mirroring the Team Lead/Manager incentive
--         table's own two separate columns). A week that nets negative
--         (more underperformers than earners) still pays ৳0, never a
--         negative amount — same floor-at-৳0-per-week rule as before.
--         An auditor who doesn't clear the eligibility floor at all
--         still gets ৳0 regardless of what their per-agent tiers would
--         otherwise say — the floor gates the WHOLE week's payout, not
--         just whether any one agent's share counts.
--
--         Real backtest on the real 8 tracked weeks (3 Oct -> 21 Nov
--         2026), with these exact settings: total payout across every
--         Sales Coach, every week = ৳591 (only one real week paid
--         anything at all) — because far more coached-agent-weeks fell
--         under the new flat-$ vintage threshold (245) than reached 75%+
--         and earned a share (97), so deductions (৳80,850) outweighed
--         gains (৳36,318) more than 2:1 before the per-week floor zeroed
--         most weeks out. FLAGGED FOR JAMIL, NOT ADJUSTED HERE: this is
--         a real, structural fact about REAL attainment levels in this
--         data combined with these exact settings, not a bug — see the
--         "QA Sales Coach Incentive" doc's "Final settings" section for
--         the full week-by-week numbers, and the parallel "everyone hits
--         75% / 100%" scenario tables (which pay healthily, e.g.
--         ৳15,994-47,522/week) showing the mechanics work fine once real
--         attainment gets there.
drop function if exists qa_incentive_winner(timestamptz, timestamptz, numeric);

create or replace function qa_incentive_payouts(p_from timestamptz, p_to timestamptz, p_floor numeric default null)
returns table(
  auditor_id uuid, auditor_name text, total_score numeric,
  new_joiner_growth_pct numeric, sales_growth_pct numeric, audit_pct numeric, coaching_pct numeric, zero_seller_recovery_pct numeric,
  eligible boolean, floor_used numeric,
  coached_revenue_usd numeric, payout_bdt numeric
)
language plpgsql stable security definer
set search_path to 'public'
as $function$
declare
  v_role text := current_app_role();
  v_floor numeric;
  v_rate_l2 numeric; v_rate_l3 numeric; v_deduction numeric;
  v_bdt_per_usd numeric := 110; -- same standing conversion used throughout this system, §8
begin
  if v_role not in ('super_admin', 'qa_manager') then
    return;
  end if;
  if p_floor is not null then
    v_floor := p_floor;
  else
    select s.eligibility_floor into v_floor from qa_incentive_settings s where s.effective_to is null;
  end if;
  select s.payout_rate_l2_pct, s.payout_rate_l3_pct, s.underperformer_deduction_usd
    into v_rate_l2, v_rate_l3, v_deduction
    from qa_incentive_settings s where s.effective_to is null;

  return query
  with car as (
    select * from qa_coached_agent_revenue(p_from, p_to)
  ),
  tiered as (
    select
      c.auditor_id,
      c.actual_usd,
      case when c.target_usd is not null and c.target_usd > 0 then c.actual_usd / c.target_usd * 100 else null end as pct,
      (c.actual_usd < coalesce(qa_underperformer_weekly_threshold(c.vintage_label, p_from::date), -1)) as is_under
    from car c
  ),
  per_auditor_payout as (
    select
      t.auditor_id,
      sum(case
            when t.is_under then -v_deduction
            when t.pct is null then 0
            when t.pct >= 100 then v_rate_l3 / 100 * t.actual_usd
            when t.pct >= 75 then v_rate_l2 / 100 * t.actual_usd
            else 0
          end) as raw_usd
    from tiered t
    group by t.auditor_id
  )
  select
    r.auditor_id, r.auditor_name, r.total_score,
    r.new_joiner_growth_pct, r.sales_growth_pct, r.audit_pct, r.coaching_pct, r.zero_seller_recovery_pct,
    (r.total_score is not null and r.total_score >= v_floor) as eligible,
    v_floor,
    r.coached_revenue_usd,
    case when r.total_score is not null and r.total_score >= v_floor
         then round(greatest(0, coalesce(pap.raw_usd, 0)) * v_bdt_per_usd, 1)
         else null end as payout_bdt
  from qa_auditor_ranking(p_from, p_to, 'team') r
  left join per_auditor_payout pap on pap.auditor_id = r.auditor_id
  order by r.total_score desc nulls last, r.auditor_name;
end;
$function$;

grant execute on function qa_incentive_payouts(timestamptz, timestamptz, numeric) to authenticated;

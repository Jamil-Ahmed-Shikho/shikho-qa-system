-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL — retire the dead DM TS3P flat-rate
-- setter fields (2026-12-14).
--
-- qa_incentive_settings.payout_rate_l2_pct / payout_rate_l3_pct were
-- superseded by dm_ts3p_tiers (schema_134) the same day schema_132
-- added set_qa_incentive_settings() -- qa_dm_payout() has read
-- dm_ts3p_tiers exclusively ever since 134, so these two columns, and
-- the setter arguments that wrote them, have done nothing since, even
-- though 132's own comment (written slightly earlier the same day)
-- still claimed they were "read by qa_dm_payout". The Impact Score
-- Portal's own IncentiveSettingsForm still rendered them as editable,
-- live "Deputy Manager's own revenue-share bands" -- Jamil: "parameters
-- we have already removed shouldn't show in the impact score
-- dashboard."
--
-- Columns are left in place (still hold their last real value, for
-- reference) -- only the setter's signature changes, dropping the
-- ability to write them from the UI. The old 4-arg function is dropped
-- first since the signature is changing (CLAUDE.md §14).
-- ============================================================

drop function if exists set_qa_incentive_settings(numeric, numeric, numeric, numeric);

create or replace function set_qa_incentive_settings(
  p_eligibility_floor numeric, p_trainer_revenue_share_pct numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_old record;
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can set these incentive settings.';
  end if;
  if p_eligibility_floor is null or p_eligibility_floor < 0 or p_eligibility_floor > 100 then
    raise exception 'The eligibility floor must be a number between 0 and 100.';
  end if;
  if p_trainer_revenue_share_pct is null or p_trainer_revenue_share_pct < 0 then
    raise exception 'The Trainer revenue-share rate must be zero or more.';
  end if;

  select * into v_old from qa_incentive_settings where effective_to is null;

  update qa_incentive_settings set effective_to = now() where effective_to is null;
  insert into qa_incentive_settings
    (eligibility_floor, auditor_revenue_share_pct, trainer_revenue_share_pct,
     payout_rate_l2_pct, payout_rate_l3_pct, underperformer_deduction_usd, created_by)
  values
    (p_eligibility_floor, coalesce(v_old.auditor_revenue_share_pct, 0.1), p_trainer_revenue_share_pct,
     coalesce(v_old.payout_rate_l2_pct, 0), coalesce(v_old.payout_rate_l3_pct, 0),
     coalesce(v_old.underperformer_deduction_usd, 2), current_app_user_id())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function set_qa_incentive_settings(numeric, numeric) from public;
grant execute on function set_qa_incentive_settings(numeric, numeric) to authenticated;

-- ============================================================
-- SHIKHO QA AUDIT MANAGEMENT SYSTEM
-- Schema 159 — Special Checks: a per-user "can manage Special Checks" switch,
-- same shape as users.can_manage_quizzes (schema_141).
-- Test this in the Supabase SQL Editor before relying on it.
--
-- Why: Jamil (2026-12-22) wants Mahmuda Hossain Panna (a Sales Coach /
-- qa_auditor) to be able to create/edit/archive Special Checks and their
-- options — the same power Super Admin / QA Manager already have over this
-- one area — without making her an admin or widening anything else she can
-- do. A per-user flag, checked alongside role, is the established pattern
-- for exactly this ("named people get one extra power, nothing else moves").
-- ============================================================

alter table users add column if not exists can_manage_campaigns boolean not null default false;

create or replace function can_manage_campaigns()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from users u
    where u.auth_id = auth.uid()
      and u.is_active
      and (u.role in ('super_admin', 'qa_manager') or u.can_manage_campaigns)
  );
$$;
revoke all on function can_manage_campaigns() from public;
grant execute on function can_manage_campaigns() to authenticated;

-- Only a Super Admin / QA Manager may grant or revoke the flag itself.
create or replace function set_campaign_manager(p_user_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_app_role() not in ('super_admin', 'qa_manager') then
    raise exception 'Only a Super Admin or Deputy Manager can change who manages Special Checks.';
  end if;
  update users set can_manage_campaigns = p_on where id = p_user_id and role <> 'agent';
  if not found then raise exception 'That person can''t be given Special Check access.'; end if;
end;
$$;
revoke all on function set_campaign_manager(uuid, boolean) from public;
grant execute on function set_campaign_manager(uuid, boolean) to authenticated;

-- Widen the three write policies (schema_014) to also admit can_manage_campaigns().
alter policy campaigns_write_admin on campaigns
  using (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns())
  with check (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns());
alter policy campaign_check_types_write_admin on campaign_check_types
  using (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns())
  with check (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns());
alter policy campaign_check_values_write_admin on campaign_check_values
  using (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns())
  with check (current_app_role() in ('super_admin', 'qa_manager') or can_manage_campaigns());

-- The two reordering functions (schema_014) have their own explicit role
-- check (not RLS-driven, since they write via a plain UPDATE under the
-- caller's own session) — widen those too.
create or replace function reorder_campaign_check_types(p_campaign_id uuid, p_ids uuid[])
returns void
language plpgsql
set search_path = public
as $$
begin
  if not can_manage_campaigns() then
    raise exception 'Only Super Admin / QA Manager — or someone given Special Check access — can manage special checks.';
  end if;
  if coalesce(array_length(p_ids, 1), 0) <> (select count(*) from campaign_check_types where campaign_id = p_campaign_id)
     or (select count(distinct i) from unnest(p_ids) i) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from campaign_check_types t where t.id = i and t.campaign_id = p_campaign_id)) then
    raise exception 'The list changed while you were reordering — reload the page and try again.';
  end if;
  update campaign_check_types t set sort_order = o.ord
    from unnest(p_ids) with ordinality as o(id, ord) where t.id = o.id;
end;
$$;

create or replace function reorder_campaign_check_values(p_check_type_id uuid, p_ids uuid[])
returns void
language plpgsql
set search_path = public
as $$
begin
  if not can_manage_campaigns() then
    raise exception 'Only Super Admin / QA Manager — or someone given Special Check access — can manage special checks.';
  end if;
  if coalesce(array_length(p_ids, 1), 0) <> (select count(*) from campaign_check_values where check_type_id = p_check_type_id)
     or (select count(distinct i) from unnest(p_ids) i) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from campaign_check_values v where v.id = i and v.check_type_id = p_check_type_id)) then
    raise exception 'The list changed while you were reordering — reload the page and try again.';
  end if;
  update campaign_check_values v set sort_order = o.ord
    from unnest(p_ids) with ordinality as o(id, ord) where v.id = o.id;
end;
$$;

-- Seed: Mahmuda Hossain Panna (Sales Coach / qa_auditor), confirmed by Jamil 2026-12-22.
update users set can_manage_campaigns = true where email = 'mahmuda.panna@shikho.com';

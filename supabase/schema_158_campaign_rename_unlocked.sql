-- ============================================================
-- SHIKHO QA AUDIT MANAGEMENT SYSTEM
-- Schema 158 — Special Checks: options and checks can be renamed any time,
-- even once a submitted audit has used them (relaxes schema_014/015).
-- Test this in the Supabase SQL Editor before relying on it.
--
-- Why: schema_014/015 froze an option's/check's TEXT the moment a submitted
-- audit used it, so a typo or a wording tweak could never be fixed — only
-- archived-and-replaced. Jamil (2026-12-22): sometimes a Special Check option
-- genuinely needs a rename, and it's fine for past answers to display under
-- the new text too (nothing about what a past answer POINTS AT changes —
-- audit_campaign_answers.value_id/check_type_id are untouched by a rename,
-- so usage counts, the Campaign Report, and the mistake tracker (schema_077)
-- all keep working exactly as before; only the label text itself changes,
-- everywhere it's read from, including historical answers).
--
-- This DROPS the two text-lock triggers/functions outright (not just the
-- app-layer messaging) — every other protection from schema_014 stays:
-- archive-not-delete, the FK that stops a used item being deleted, the
-- 10-active-options cap, the parent-is-fixed triggers, reordering.
-- ============================================================

drop trigger if exists trg_campaign_check_values_lock on campaign_check_values;
drop trigger if exists trg_campaign_check_types_lock on campaign_check_types;
drop function if exists campaign_value_text_lock();
drop function if exists campaign_check_type_text_lock();

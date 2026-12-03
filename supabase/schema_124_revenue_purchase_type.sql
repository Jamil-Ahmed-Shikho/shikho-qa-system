-- ============================================================
-- SHIKHO SALES EXCELLENCE PORTAL
-- Schema 124 — capture cf_purchase_type on revenue transactions (§8)
--
-- Jamil asked for a course-wise sales report broken down by purchase type
-- (full / installment / quarter / remaining sale). Confirmed live
-- (read-only CRM probe, 2026-12-04): every revenue event already carries
-- a cf_purchase_type custom field, same place cf_course_name already
-- comes from — no new CRM call needed, just one more field read off data
-- already being fetched.
--
-- Stored as plain nullable text, deliberately with NO check constraint:
-- the live value set turned out to be richer than described up front
-- (confirmed: full, installment, quarter, remaining, AND backlog — a 5th
-- value nobody mentioned) and the CRM's own full enumeration isn't
-- documented, so this follows the same caution already used for
-- course_name and call_status elsewhere in this system — never let a
-- future CRM-side value break a sync.
--
-- Null here means one of two things, both normal: (1) this row was
-- synced before this migration/the matching mapping-script change landed
-- (will fill in once the historical backfill, a separate step, runs), or
-- (2) the CRM genuinely sent no value for this event. The report built on
-- top of this shows these as "Not captured" rather than guessing.
-- ============================================================

alter table agent_revenue_transactions
  add column if not exists purchase_type text;

comment on column agent_revenue_transactions.purchase_type is
  'cf_purchase_type from the CRM event — e.g. full, installment, quarter, remaining, backlog. Not an exhaustive/enforced list. Null = not yet captured (pre-migration row) or the CRM sent none.';

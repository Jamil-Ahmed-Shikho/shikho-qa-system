-- schema_127: Google Calendar sync for coaching sessions (Briefings).
-- Additive only — stores the calendar event id (needed to later patch/cancel
-- the same event) and the Meet link (shown in-app / in emails), both
-- nullable. No change to any existing constraint, trigger, or RLS policy —
-- a row with both null simply means calendar sync hasn't run (or is off,
-- or failed) for that booking, same "absence is not an error" shape as
-- every other optional field on this table.

alter table briefings add column if not exists google_calendar_event_id text;
alter table briefings add column if not exists google_meet_link text;

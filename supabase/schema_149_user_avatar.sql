-- ============================================================
-- SHIKHO QA SYSTEM — Self-serve, optional profile photo
-- Jamil, 2026-12-17: every user should be able to upload their own
-- profile photo (never set by an admin), and it must never be mandatory.
-- ============================================================

alter table users add column if not exists avatar_url text;

-- Private-by-default convention broken deliberately: a profile photo the
-- user chose to upload isn't sensitive the way a call recording or a quiz
-- source PDF is (schema_143's own "private bucket, service-role only"
-- reasoning doesn't apply here) — public = true lets every page that shows
-- someone's photo (the header, any future avatar) load it straight from
-- Supabase's CDN with no signed-URL/proxy hop. Only the server (service
-- role, via the upload/remove actions) ever writes to it — no storage
-- policy is needed for that, same as 'quiz-sources'.
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

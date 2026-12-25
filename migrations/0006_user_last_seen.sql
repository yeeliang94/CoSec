-- When a person last used the app. Sessions end at sign-out, so the Users list keeps it here.
ALTER TABLE "user" ADD COLUMN last_seen_at integer;
UPDATE "user" SET last_seen_at = (SELECT max(s.updated_at) FROM session s WHERE s.user_id = "user".id);

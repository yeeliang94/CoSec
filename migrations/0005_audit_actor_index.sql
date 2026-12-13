-- A person's activity and the Users list's "Last active" read the audit log by who acted.
CREATE INDEX IF NOT EXISTS audit_events_actor_time ON audit_events (actor_id, created_at);

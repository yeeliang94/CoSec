-- Performance indexes on high-traffic foreign keys and query filters.
CREATE INDEX IF NOT EXISTS officer_events_company_idx ON officer_events (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS documents_company_idx ON documents (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS session_user_idx ON session (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS session_expires_idx ON session (expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_user_idx ON account (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS document_generations_case_company_created_idx ON document_generations (case_id, company_id, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS document_generations_family_status_created_idx ON document_generations (family_id, status, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS record_field_definitions_scope_idx ON record_field_definitions (scope);

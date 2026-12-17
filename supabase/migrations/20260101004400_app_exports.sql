-- ============================================================================
--  Étape 7 — /app Phase 1 : export de données (bucket privé) + audit.
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exports', 'exports', false, 20971520, array['application/json','text/plain','application/pdf'])
on conflict (id) do nothing;
insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004400', 'app_exports') on conflict do nothing;

-- ============================================================================
--  RDV sans Cal.com : demande de créneau directe (fallback), rate-limit IP hachée.
--  Cal.com reste prioritaire dès qu'un lien est configuré (admin_settings.lien_agenda).
-- ============================================================================
alter table public.appointments add column if not exists ip_hash text;
create index if not exists appointments_ip_idx on public.appointments (ip_hash, created_at desc);
insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004300', 'rdv_request_fallback') on conflict do nothing;

-- ============================================================================
--  Audit A→Z : les réponses clients passent uniquement par l'Edge app-api
--  (service_role). On retire l'insert direct authenticated pour empêcher
--  l'injection d'une réponse sur le ticket d'un autre client.
-- ============================================================================
drop policy if exists "ticket_replies_client_insert" on public.ticket_replies;
insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004600', 'ticket_replies_hardening') on conflict do nothing;

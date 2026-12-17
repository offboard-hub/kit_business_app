-- ============================================================================
--  Durcissement : la liste d'attente passe OBLIGATOIREMENT par l'Edge waitlist-submit
--  (honeypot + rate-limit IP + validation). Plus d'insertion directe anon/authenticated.
-- ============================================================================
drop policy if exists "waitlist_insert_public" on public.waitlist_options;
-- Aucune policy INSERT pour anon/authenticated : seul service_role (Edge) insère.
-- (La lecture reste réservée à l'admin ; l'Edge renvoie la référence.)

-- Rappel : les tables de clés (client_api_keys, client_ai_endpoints) n'ont volontairement
-- aucune policy authenticated/anon (service_role uniquement).
insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004100', 'waitlist_edge_hardening') on conflict do nothing;

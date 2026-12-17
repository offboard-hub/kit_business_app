-- ============================================================================
--  Étape 2 — BYOK (Bring Your Own Keys) : prix réduits + clés client chiffrées
-- ============================================================================
alter table public.catalog_items
  add column if not exists prix_base_byok numeric(12,2),
  add column if not exists prix_mensuel_byok numeric(12,2);

alter table public.waitlist_options add column if not exists byok boolean not null default false;
alter table public.leads add column if not exists byok boolean not null default false;

-- Grille BYOK (hypothèses validées : le client fournit ses propres clés API) :
-- bases : Chatbot 1 200 / Prospection 2 000 / Cerveau 1 500 MAD ;
-- Connecté : Drive/Agenda +200, Notion +150, Microsoft 365 +150 (setup/gestion) ;
-- Sur mesure : 3 500 MAD (la vérification Google/CASA reste à la charge de la plateforme).
update public.catalog_items set prix_base_byok = 1200 where agent='chatbot_site' and niveau='essentiel';
update public.catalog_items set prix_base_byok = 2000 where agent='prospection_b2b' and niveau='essentiel';
update public.catalog_items set prix_base_byok = 1500 where agent='cerveau_entreprise' and niveau='essentiel';
update public.catalog_items set prix_mensuel_byok = 200 where niveau='connecte' and metadata->>'option' = 'google_service_account';
update public.catalog_items set prix_mensuel_byok = 150 where niveau='connecte' and metadata->>'option' = 'notion';
update public.catalog_items set prix_mensuel_byok = 150 where niveau='connecte' and metadata->>'option' = 'microsoft_365';
update public.catalog_items set prix_mensuel_byok = 3500 where niveau='sur_mesure';

create table if not exists public.client_api_keys (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  provider text not null check (provider in ('deepseek','gemini','openrouter','resend','places','google_service_account')),
  label text,
  encrypted_key text not null,
  key_hint text,
  statut text not null default 'non_testee' check (statut in ('non_testee','valide','invalide')),
  last_error text,
  last_tested_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, provider)
);
-- Aucune policy authenticated/anon : les clés chiffrées ne sont jamais lisibles
-- directement. Seules les Edge Functions (service_role) y accèdent ; l'UI passe
-- par client-byok qui ne renvoie que provider/label/key_hint/statut.
alter table public.client_api_keys enable row level security;

insert into public.admin_settings (cle, valeur) values
 ('byok_enabled', 'true'::jsonb),
 ('byok_providers', '["deepseek","gemini","openrouter","resend","places","google_service_account"]'::jsonb)
on conflict (cle) do nothing;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101003800', 'byok_pricing_and_keys') on conflict do nothing;

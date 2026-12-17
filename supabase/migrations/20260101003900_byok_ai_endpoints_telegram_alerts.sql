-- ============================================================================
--  Étape 3 + BYOK universel :
--  - client_ai_endpoints : n'importe quelle clé/modèle IA (OpenAI-compatible / Anthropic)
--  - alertes Telegram : outbox + triggers waitlist/ticket + déduplication
-- ============================================================================
create table if not exists public.client_ai_endpoints (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  nom text not null,
  format text not null check (format in ('openai','anthropic')),
  base_url text not null,
  modele text not null,
  cle_chiffree text not null,
  cle_indice text,
  statut text not null default 'non_testee' check (statut in ('non_testee','valide','invalide')),
  last_error text,
  last_tested_at timestamptz,
  est_defaut boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, nom)
);
-- Un seul modèle IA par défaut par client.
create unique index if not exists client_ai_endpoints_defaut_idx on public.client_ai_endpoints (client_id) where est_defaut = true;
-- Aucune policy authenticated/anon : accès service_role (Edge) uniquement ; clé jamais exposée.
alter table public.client_ai_endpoints enable row level security;

alter table public.telegram_outbox add column if not exists dedupe_key text;
-- Index unique complet (les NULL restent multiples) pour permettre ON CONFLICT (dedupe_key).
create unique index if not exists telegram_outbox_dedupe_idx on public.telegram_outbox (dedupe_key);

-- Trigger : nouvelle demande liste d'attente → alerte admin.
create or replace function public.waitlist_vers_outbox() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nom text; v_payload jsonb;
begin
  select nom into v_nom from public.catalog_items where id = new.option_id;
  v_payload := jsonb_build_object(
    'waitlist_id', new.id, 'option', coalesce(v_nom, 'Sur mesure'), 'entreprise', new.entreprise,
    'nom', new.nom, 'budget', new.budget_mensuel, 'email', new.email, 'byok', new.byok,
    'created_at', new.created_at
  );
  insert into public.telegram_outbox (kind, payload, dedupe_key)
  values ('waitlist_new', v_payload, 'waitlist:' || new.id::text)
  on conflict (dedupe_key) do nothing;
  return new;
end $$;
drop trigger if exists trg_waitlist_outbox on public.waitlist_options;
create trigger trg_waitlist_outbox after insert on public.waitlist_options
  for each row execute function public.waitlist_vers_outbox();

-- Trigger : nouveau ticket support → alerte admin.
create or replace function public.ticket_vers_outbox() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ent text; v_payload jsonb;
begin
  select nom_entreprise into v_ent from public.agence_tenants where id = new.client_id;
  v_payload := jsonb_build_object('ticket_id', new.id, 'entreprise', v_ent, 'sujet', new.sujet, 'priorite', new.priorite, 'message', left(new.message, 400), 'created_at', new.created_at);
  insert into public.telegram_outbox (kind, payload, dedupe_key)
  values ('ticket_new', v_payload, 'ticket:' || new.id::text)
  on conflict (dedupe_key) do nothing;
  return new;
end $$;
drop trigger if exists trg_ticket_outbox on public.tickets;
create trigger trg_ticket_outbox after insert on public.tickets
  for each row execute function public.ticket_vers_outbox();

insert into public.admin_settings (cle, valeur) values
 ('notify_enabled', 'true'::jsonb)
on conflict (cle) do nothing;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101003900', 'byok_ai_endpoints_telegram_alerts') on conflict do nothing;

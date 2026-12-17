-- ============================================================================
--  17/12/2026 — Automatisation des 3 agents Phase 1
--  - fiche client enrichie (ville, site web, code Telegram)
--  - liste de prospects B2B automatiques
-- ============================================================================
alter table public.agence_tenants
  add column if not exists ville text,
  add column if not exists telegram_link_code text,
  add column if not exists telegram_chat_id text,
  add column if not exists prospection_active boolean not null default true;

update public.agence_tenants
set telegram_link_code = upper(substr(md5(random()::text || id::text), 1, 8))
where telegram_link_code is null;

alter table public.agence_tenants
  alter column telegram_link_code set default upper(substr(md5(random()::text), 1, 8)),
  alter column telegram_link_code set not null;

create unique index if not exists agence_tenants_telegram_code_idx on public.agence_tenants(telegram_link_code);

create table if not exists public.agence_prospects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  entreprise text not null,
  contact_nom text,
  email text,
  telephone text,
  ville text,
  adresse text,
  site_web text,
  source text not null default 'google_places',
  secteur text,
  statut text not null default 'nouveau', -- nouveau | brouillon | email_envoye | repondu | rdv | stop | a_qualifier
  score int,
  email_objet text,
  email_corps text,
  sent_at timestamptz,
  erreur text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists agence_prospects_dedupe_idx
  on public.agence_prospects(tenant_id, lower(entreprise), coalesce(telephone, ''));

create index if not exists agence_prospects_tenant_idx on public.agence_prospects(tenant_id, created_at desc);
create index if not exists agence_prospects_statut_idx on public.agence_prospects(tenant_id, statut);

alter table public.agence_prospects enable row level security;

drop policy if exists "agence_prospects_owner" on public.agence_prospects;
create policy "agence_prospects_owner" on public.agence_prospects
  for all using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists "agence_prospects_admin" on public.agence_prospects;
create policy "agence_prospects_admin" on public.agence_prospects
  for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.agence_prospects_touch() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_agence_prospects_touch on public.agence_prospects;
create trigger trg_agence_prospects_touch before update on public.agence_prospects
  for each row execute function public.agence_prospects_touch();

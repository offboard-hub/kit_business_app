-- ============================================================================
--  Studio Agence — Étape 1 : catalogue 3 niveaux, liste d'attente, RDV/devis,
--  espace client /app (schéma + RLS + helpers + catalogue initial).
--  Les paiements existants des 3 agents ne sont PAS touchés.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helpers RLS (security definer)
-- ----------------------------------------------------------------------------
create or replace function public.est_admin_plateforme() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;



-- ----------------------------------------------------------------------------
-- 1. Catalogue (prix éditables admin, aucune valeur codée en dur côté site)
-- ----------------------------------------------------------------------------
create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  niveau text not null check (niveau in ('essentiel','connecte','sur_mesure')),
  nom text not null,
  description text,
  prix_base numeric(12,2),
  prix_mensuel numeric(12,2),
  devise text not null default 'MAD' check (devise in ('MAD','EUR','USD','FCFA','XAF')),
  statut text not null default 'liste_attente' check (statut in ('disponible','liste_attente')),
  ordre int not null default 0,
  actif boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent, niveau, nom)
);
create index if not exists catalog_agent_idx on public.catalog_items (agent, ordre);

alter table public.catalog_items enable row level security;
drop policy if exists "catalog_lecture_publique" on public.catalog_items;
create policy "catalog_lecture_publique" on public.catalog_items
  for select to anon, authenticated using (actif = true);
drop policy if exists "catalog_admin" on public.catalog_items;
create policy "catalog_admin" on public.catalog_items
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- ----------------------------------------------------------------------------
-- 2. Leads unifiés (waitlist / démo / contact) + demandes liste d'attente
-- ----------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('waitlist','demo','contact','appointment')),
  email text not null,
  nom text,
  entreprise text,
  telephone text,
  consentement boolean not null default false,
  message text,
  statut text not null default 'nouveau'
    check (statut in ('nouveau','contacte','rdv_planifie','devis_envoye','paye','perdu')),
  lang text not null default 'fr' check (lang in ('fr','en','ar')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_email_idx on public.leads (lower(email));
create index if not exists leads_statut_idx on public.leads (statut, created_at desc);

alter table public.leads enable row level security;
drop policy if exists "leads_admin" on public.leads;
create policy "leads_admin" on public.leads
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

create table if not exists public.waitlist_options (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lead_id uuid references public.leads(id) on delete set null,
  email text not null,
  nom text,
  entreprise text,
  telephone text,
  option_id uuid not null references public.catalog_items(id) on delete restrict,
  budget_mensuel text not null check (budget_mensuel in ('<500','500-1500','1500-3000','>3000')),
  message text,
  consentement boolean not null check (consentement = true),
  statut text not null default 'nouveau' check (statut in ('nouveau','contacte','converti')),
  ip_hash text,
  source text not null default 'site',
  updated_at timestamptz not null default now()
);
create unique index if not exists waitlist_unique_email_option on public.waitlist_options (lower(email), option_id);
create index if not exists waitlist_rate_idx on public.waitlist_options (ip_hash, created_at desc);
create index if not exists waitlist_option_idx on public.waitlist_options (option_id, created_at desc);

alter table public.waitlist_options enable row level security;
drop policy if exists "waitlist_insert_public" on public.waitlist_options;
create policy "waitlist_insert_public" on public.waitlist_options
  for insert to anon, authenticated
  with check (consentement = true);
drop policy if exists "waitlist_admin" on public.waitlist_options;
create policy "waitlist_admin" on public.waitlist_options
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- Crée automatiquement le lead associé (même en insertion publique directe).
create or replace function public.waitlist_creer_lead() returns trigger
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  if new.lead_id is not null then return new; end if;
  insert into public.leads (source, email, nom, entreprise, telephone, consentement, message, statut)
  values ('waitlist', new.email, new.nom, new.entreprise, new.telephone, new.consentement, new.message, 'nouveau')
  returning id into lid;
  update public.waitlist_options set lead_id = lid where id = new.id;
  return new;
end $$;
drop trigger if exists trg_waitlist_creer_lead on public.waitlist_options;
create trigger trg_waitlist_creer_lead after insert on public.waitlist_options
  for each row execute function public.waitlist_creer_lead();

create table if not exists public.admin_settings (
  cle text primary key,
  valeur jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.admin_settings enable row level security;
drop policy if exists "admin_settings_admin" on public.admin_settings;
create policy "admin_settings_admin" on public.admin_settings
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- ----------------------------------------------------------------------------
-- 3. RDV, devis, paiements uniques (parcours séparé des agents)
-- ----------------------------------------------------------------------------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete set null,
  date timestamptz not null,
  statut text not null default 'planifie' check (statut in ('planifie','effectue','annule')),
  source text not null default 'calcom' check (source in ('calcom','calendly','manuel')),
  external_event_id text unique,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointments_lead_idx on public.appointments (lead_id, date desc);
alter table public.appointments enable row level security;
drop policy if exists "appointments_admin" on public.appointments;
create policy "appointments_admin" on public.appointments
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  numero text unique not null,
  lead_id uuid not null references public.leads(id) on delete restrict,
  description text not null,
  montant numeric(12,2) not null check (montant > 0),
  devise text not null check (devise in ('MAD','EUR','USD','FCFA','XAF')),
  zone text,
  passerelle text not null check (passerelle in ('youcan','saspay')),
  option_ids uuid[] not null default '{}',
  acompte_pourcentage int not null default 0 check (acompte_pourcentage between 0 and 100),
  conditions text,
  lien_paiement text,
  token uuid unique not null default gen_random_uuid(),
  validite timestamptz,
  statut text not null default 'brouillon' check (statut in ('brouillon','envoye','paye','expire')),
  envoye_at timestamptz,
  paye_at timestamptz,
  reminder_j3_sent boolean not null default false,
  reminder_j7_sent boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quotes_lead_idx on public.quotes (lead_id, created_at desc);
alter table public.quotes enable row level security;
drop policy if exists "quotes_admin" on public.quotes;
create policy "quotes_admin" on public.quotes
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

create table if not exists public.quote_payments (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  type text not null check (type in ('acompte','solde','unique')),
  montant numeric(12,2) not null check (montant > 0),
  devise text not null check (devise in ('MAD','EUR','USD','FCFA','XAF')),
  passerelle text not null check (passerelle in ('youcan','saspay')),
  statut text not null default 'pending' check (statut in ('pending','paid','failed','expired')),
  provider_ref text,
  checkout_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (quote_id, type)
);
create unique index if not exists quote_payments_provider_ref on public.quote_payments (passerelle, provider_ref) where provider_ref is not null;
alter table public.quote_payments enable row level security;
drop policy if exists "quote_payments_admin" on public.quote_payments;
create policy "quote_payments_admin" on public.quote_payments
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.agence_tenants(id) on delete set null,
  quote_id uuid references public.quotes(id) on delete set null,
  numero text unique not null,
  montant numeric(12,2) not null,
  devise text not null,
  pdf_path text,
  emis_at timestamptz not null default now()
);
alter table public.invoices enable row level security;
drop policy if exists "invoices_admin" on public.invoices;
create policy "invoices_admin" on public.invoices
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- ----------------------------------------------------------------------------
-- 4. Espace client /app — membres, profil, agents, sources, équipe, facturation
-- ----------------------------------------------------------------------------
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'membre' check (role in ('owner','admin','membre')),
  statut text not null default 'actif' check (statut in ('invite','actif','retire')),
  invited_email text,
  created_at timestamptz not null default now(),
  unique (client_id, user_id)
);
create index if not exists members_user_idx on public.members (user_id, statut);
create index if not exists members_client_idx on public.members (client_id, statut);

create or replace function public.est_membre(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members m
    where m.client_id = p_client and m.user_id = auth.uid() and m.statut = 'actif'
  );
$$;

create or replace function public.est_admin_client(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members m
    where m.client_id = p_client and m.user_id = auth.uid() and m.statut = 'actif'
      and m.role in ('owner','admin')
  );
$$;

grant execute on function public.est_admin_plateforme() to authenticated;
grant execute on function public.est_membre(uuid) to authenticated;
grant execute on function public.est_admin_client(uuid) to authenticated;
alter table public.members enable row level security;
drop policy if exists "members_lecture" on public.members;
create policy "members_lecture" on public.members
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "members_admin_client" on public.members;
create policy "members_admin_client" on public.members
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

-- Protéger le dernier owner (mise à jour) — l'Edge/le back-office gèrent la suppression.
create or replace function public.members_proteger_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'owner' and (new.role <> 'owner' or new.statut = 'retire') then
    if not exists (
      select 1 from public.members m
      where m.client_id = old.client_id and m.id <> old.id and m.role = 'owner' and m.statut = 'actif'
    ) then
      raise exception 'Impossible de retirer le dernier propriétaire du client.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_members_proteger_owner on public.members;
create trigger trg_members_proteger_owner before update on public.members
  for each row execute function public.members_proteger_owner();

create table if not exists public.client_profiles (
  client_id uuid primary key references public.agence_tenants(id) on delete cascade,
  outils text[] not null default '{}',
  documents text[] not null default '{}',
  canaux text[] not null default '{}',
  lang text not null default 'fr' check (lang in ('fr','en','ar')),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.client_profiles enable row level security;
drop policy if exists "client_profiles_lecture" on public.client_profiles;
create policy "client_profiles_lecture" on public.client_profiles
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "client_profiles_ecriture" on public.client_profiles;
create policy "client_profiles_ecriture" on public.client_profiles
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.agent_configs (
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (client_id, agent)
);
alter table public.agent_configs enable row level security;
drop policy if exists "agent_configs_lecture" on public.agent_configs;
create policy "agent_configs_lecture" on public.agent_configs
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "agent_configs_ecriture" on public.agent_configs;
create policy "agent_configs_ecriture" on public.agent_configs
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.knowledge_collections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  nom text not null,
  description text,
  created_at timestamptz not null default now()
);
alter table public.knowledge_collections enable row level security;
drop policy if exists "knowledge_collections_lecture" on public.knowledge_collections;
create policy "knowledge_collections_lecture" on public.knowledge_collections
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "knowledge_collections_ecriture" on public.knowledge_collections;
create policy "knowledge_collections_ecriture" on public.knowledge_collections
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

alter table public.agence_knowledge add column if not exists collection_id uuid references public.knowledge_collections(id) on delete set null;
create index if not exists agence_knowledge_collection_idx on public.agence_knowledge (collection_id);

create table if not exists public.collection_access (
  collection_id uuid not null references public.knowledge_collections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (collection_id, user_id)
);
alter table public.collection_access enable row level security;
drop policy if exists "collection_access_lecture" on public.collection_access;
create policy "collection_access_lecture" on public.collection_access
  for select to authenticated using (
    exists (select 1 from public.knowledge_collections kc where kc.id = collection_id and public.est_membre(kc.client_id))
    or public.est_admin_plateforme()
  );
drop policy if exists "collection_access_ecriture" on public.collection_access;
create policy "collection_access_ecriture" on public.collection_access
  for all to authenticated using (
    exists (select 1 from public.knowledge_collections kc where kc.id = collection_id and public.est_admin_client(kc.client_id))
    or public.est_admin_plateforme()
  ) with check (
    exists (select 1 from public.knowledge_collections kc where kc.id = collection_id and public.est_admin_client(kc.client_id))
    or public.est_admin_plateforme()
  );

create table if not exists public.client_sources (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  type text not null check (type in ('pdf','docx','xlsx','txt','url','drive')),
  nom text not null,
  url text,
  storage_path text,
  taille int,
  statut text not null default 'en_cours' check (statut in ('en_cours','indexe','echec')),
  erreur text,
  collection_id uuid references public.knowledge_collections(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.client_sources enable row level security;
drop policy if exists "client_sources_lecture" on public.client_sources;
create policy "client_sources_lecture" on public.client_sources
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "client_sources_ecriture" on public.client_sources;
create policy "client_sources_ecriture" on public.client_sources
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.telegram_invites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  code text unique not null,
  expire_at timestamptz,
  used_at timestamptz,
  used_by_chat_id text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.telegram_invites enable row level security;
drop policy if exists "telegram_invites_lecture" on public.telegram_invites;
create policy "telegram_invites_lecture" on public.telegram_invites
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "telegram_invites_ecriture" on public.telegram_invites;
create policy "telegram_invites_ecriture" on public.telegram_invites
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.prospect_replies (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  prospect_id uuid references public.agence_prospects(id) on delete set null,
  contenu text,
  recu_at timestamptz not null default now()
);
alter table public.prospect_replies enable row level security;
drop policy if exists "prospect_replies_lecture" on public.prospect_replies;
create policy "prospect_replies_lecture" on public.prospect_replies
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "prospect_replies_ecriture" on public.prospect_replies;
create policy "prospect_replies_ecriture" on public.prospect_replies
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.unsubscribes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists unsubscribes_unique_email on public.unsubscribes (client_id, lower(email));
alter table public.unsubscribes enable row level security;
drop policy if exists "unsubscribes_lecture" on public.unsubscribes;
create policy "unsubscribes_lecture" on public.unsubscribes
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "unsubscribes_ecriture" on public.unsubscribes;
create policy "unsubscribes_ecriture" on public.unsubscribes
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  sujet text not null,
  message text not null,
  statut text not null default 'ouvert' check (statut in ('ouvert','en_cours','ferme')),
  priorite text not null default 'normale' check (priorite in ('basse','normale','haute')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tickets enable row level security;
drop policy if exists "tickets_lecture" on public.tickets;
create policy "tickets_lecture" on public.tickets
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "tickets_creation" on public.tickets;
create policy "tickets_creation" on public.tickets
  for insert to authenticated with check (public.est_membre(client_id) and user_id = auth.uid());
drop policy if exists "tickets_admin" on public.tickets;
create policy "tickets_admin" on public.tickets
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.usage_counters (
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  periode date not null,
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  messages int not null default 0,
  documents int not null default 0,
  places_requests int not null default 0,
  emails int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (client_id, periode, agent)
);
alter table public.usage_counters enable row level security;
drop policy if exists "usage_counters_lecture" on public.usage_counters;
create policy "usage_counters_lecture" on public.usage_counters
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  client_id uuid references public.agence_tenants(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  cible text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_client_idx on public.audit_log (client_id, created_at desc);
alter table public.audit_log enable row level security;
drop policy if exists "audit_log_lecture" on public.audit_log;
create policy "audit_log_lecture" on public.audit_log
  for select to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme());
-- Insert/update/delete : service_role uniquement (append-only).

create table if not exists public.data_exports (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  statut text not null default 'en_cours' check (statut in ('en_cours','pret','echec')),
  fichier_path text,
  created_at timestamptz not null default now()
);
alter table public.data_exports enable row level security;
drop policy if exists "data_exports_lecture" on public.data_exports;
create policy "data_exports_lecture" on public.data_exports
  for select to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme());
drop policy if exists "data_exports_ecriture" on public.data_exports;
create policy "data_exports_ecriture" on public.data_exports
  for all to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme())
  with check (public.est_admin_client(client_id) or public.est_admin_plateforme());

create table if not exists public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  demande_par uuid references auth.users(id) on delete set null,
  statut text not null default 'en_attente' check (statut in ('en_attente','traite','annule')),
  created_at timestamptz not null default now(),
  traite_at timestamptz
);
alter table public.deletion_requests enable row level security;
drop policy if exists "deletion_requests_lecture" on public.deletion_requests;
create policy "deletion_requests_lecture" on public.deletion_requests
  for select to authenticated using (public.est_admin_client(client_id) or public.est_admin_plateforme());
drop policy if exists "deletion_requests_ecriture" on public.deletion_requests;
create policy "deletion_requests_ecriture" on public.deletion_requests
  for insert to authenticated with check (public.est_admin_client(client_id) and demande_par = auth.uid());
drop policy if exists "deletion_requests_admin" on public.deletion_requests;
create policy "deletion_requests_admin" on public.deletion_requests
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- ----------------------------------------------------------------------------
-- 5. Alertes Telegram (outbox + retry)
-- ----------------------------------------------------------------------------
create table if not exists public.telegram_outbox (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  statut text not null default 'pending' check (statut in ('pending','sent','failed')),
  attempts int not null default 0,
  last_error text,
  next_retry_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists telegram_outbox_statut_idx on public.telegram_outbox (statut, next_retry_at);
alter table public.telegram_outbox enable row level security;
drop policy if exists "telegram_outbox_admin" on public.telegram_outbox;
create policy "telegram_outbox_admin" on public.telegram_outbox
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

-- ----------------------------------------------------------------------------
-- 6. Catalogue initial (PRIX = hypothèses à valider admin, éditables)
--    Essentiel 1500 / 2500 / 1900 MAD ; Connecté +600 Drive/Agenda,
--    +300 Notion, +500 Microsoft 365 ; Sur mesure à partir de 3500 MAD
--    (liste d'attente, sur devis, aucune date promise).
-- ----------------------------------------------------------------------------
insert into public.catalog_items (agent, niveau, nom, description, prix_base, prix_mensuel, devise, statut, ordre, metadata) values
 ('chatbot_site','essentiel','Chatbot site web — Essentiel','Widget chatbot installé sur votre site, réponses 24h/24 à partir de vos contenus, e-mails Resend et base de connaissances. Fonctionne pour toute entreprise.',1500,0,'MAD','disponible',10,'{"base":true}'),
 ('prospection_b2b','essentiel','Prospection B2B — Essentiel','Recherche de prospects (Google Places), e-mails personnalisés via Resend, suivi des réponses et désinscriptions. Secteurs et villes ciblés.',2500,0,'MAD','disponible',20,'{"base":true}'),
 ('cerveau_entreprise','essentiel','Cerveau d’entreprise — Essentiel','Base de connaissances privée (documents, site web), réponses par Telegram ou espace web, collections et droits par membre.',1900,0,'MAD','disponible',30,'{"base":true}'),
 ('chatbot_site','connecte','Connecté — Drive / Agenda (compte de service)','Partage d’un dossier Drive ou d’un agenda avec notre compte de service Google. Nécessite un abonnement Google Workspace ou un espace partagé.',0,600,'MAD','disponible',11,'{"option":"google_service_account"}'),
 ('prospection_b2b','connecte','Connecté — Drive / Agenda (compte de service)','Export des prospects vers Drive/Sheets et prise de rendez-vous dans un agenda partagé via compte de service Google.',0,600,'MAD','disponible',21,'{"option":"google_service_account"}'),
 ('cerveau_entreprise','connecte','Connecté — Drive / Agenda (compte de service)','Synchronisation d’un dossier Drive ou d’un agenda partagé pour votre base de connaissances et vos rendez-vous.',0,600,'MAD','disponible',31,'{"option":"google_service_account"}'),
 ('chatbot_site','connecte','Connecté — Notion','Connexion d’une base Notion pour alimenter les réponses du chatbot (FAQ, produits, procédures).',0,300,'MAD','disponible',12,'{"option":"notion"}'),
 ('prospection_b2b','connecte','Connecté — Notion','Export des prospects et suivi commercial dans votre base Notion.',0,300,'MAD','disponible',22,'{"option":"notion"}'),
 ('cerveau_entreprise','connecte','Connecté — Notion','Synchronisation de vos pages Notion dans la base de connaissances de l’agent.',0,300,'MAD','disponible',32,'{"option":"notion"}'),
 ('chatbot_site','connecte','Connecté — Microsoft 365 (consentement administrateur)','Connexion Microsoft 365 (SharePoint/Outlook) avec consentement administrateur de votre organisation.',0,500,'MAD','disponible',13,'{"option":"microsoft_365"}'),
 ('prospection_b2b','connecte','Connecté — Microsoft 365 (consentement administrateur)','Synchronisation des e-mails et contacts Microsoft 365, avec consentement administrateur.',0,500,'MAD','disponible',23,'{"option":"microsoft_365"}'),
 ('cerveau_entreprise','connecte','Connecté — Microsoft 365 (consentement administrateur)','Synchronisation SharePoint/OneDrive dans la base de connaissances, avec consentement administrateur.',0,500,'MAD','disponible',33,'{"option":"microsoft_365"}'),
 ('chatbot_site','sur_mesure','Sur mesure — Gmail / Drive complet / agenda bidirectionnel','Lecture Gmail, accès complet au Drive et agenda bidirectionnel par connexion directe. Nécessite la vérification Google (scopes restreints) — liste d’attente, sur devis, aucune date promise.',0,3500,'MAD','liste_attente',14,'{"option":"google_sur_mesure","a_partir_de":3500}'),
 ('prospection_b2b','sur_mesure','Sur mesure — Gmail / Drive complet / agenda bidirectionnel','Lecture Gmail, accès complet au Drive et agenda bidirectionnel par connexion directe. Nécessite la vérification Google (scopes restreints) — liste d’attente, sur devis, aucune date promise.',0,3500,'MAD','liste_attente',24,'{"option":"google_sur_mesure","a_partir_de":3500}'),
 ('cerveau_entreprise','sur_mesure','Sur mesure — Gmail / Drive complet / agenda bidirectionnel','Lecture Gmail, accès complet au Drive et agenda bidirectionnel par connexion directe. Nécessite la vérification Google (scopes restreints) — liste d’attente, sur devis, aucune date promise.',0,3500,'MAD','liste_attente',34,'{"option":"google_sur_mesure","a_partir_de":3500}')
on conflict (agent, niveau, nom) do nothing;

insert into public.admin_settings (cle, valeur) values
 ('seuil_interet', '10'::jsonb),
 ('lien_agenda', '""'::jsonb),
 ('validite_devis_jours', '14'::jsonb),
 ('devise_defaut', '"MAD"'::jsonb),
 ('budgets', '["<500","500-1500","1500-3000",">3000"]'::jsonb)
on conflict (cle) do nothing;

-- Enregistrement migration
insert into supabase_migrations.schema_migrations (version, name)
values ('20260101003700', 'catalogue_app_schema') on conflict do nothing;

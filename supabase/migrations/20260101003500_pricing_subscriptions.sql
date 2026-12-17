-- ============================================================================
--  17/12/2026 — STUDIO AGENCE : forfaits (pricing_plans), abonnements
--  (subscriptions) et liste d'attente VIP Meta (waitlist_meta).
--
--  • pricing_plans : catalogue public des 3 forfaits Phase 1
--      Starter  390 MAD / 25 000 FCFA / 39 EUR / 39 USD — 1 agent, 1 500 messages/mois
--      Business 890 MAD / 55 000 FCFA / 89 EUR / 89 USD — 3 agents, 5 000 messages
--               + 1 000 e-mails/mois
--      Scale   1 790 MAD / 115 000 FCFA / 179 EUR / 179 USD — 3 agents multi-sites,
--               20 000 messages + 5 000 e-mails/mois
--    Remise annuelle : 20 % → total annuel = 12 × prix mensuel × 0,80
--    (3 744 / 8 544 / 17 184 MAD ; 240 000 / 528 000 / 1 104 000 FCFA ;
--     374,40 / 854,40 / 1 718,40 EUR ou USD).
--    AUCUNE mention Instagram/WhatsApp dans les forfaits (agents Meta = liste
--    d'attente VIP gratuite, hors forfaits).
--
--  • subscriptions : cycle de vie d'un abonnement payé (pending → active →
--    expired / failed), rattaché à un tenant agence_tenants.
--    Montant = TOTAL encaissé (annuel = 12 × mensuel × 0,80), jamais un
--    montant envoyé par le client.
--
--  • waitlist_meta : liste d'attente VIP des agents Meta (Instagram/WhatsApp).
--    Insertion publique (anon) autorisée, lecture réservée aux admins.
-- ============================================================================

-- ----------------------------------------------------------------------------
--  1. FORFAITS
-- ----------------------------------------------------------------------------
create table if not exists public.pricing_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('starter', 'business', 'scale')),
  nom text not null,
  prix_mad numeric(12, 2) not null check (prix_mad >= 0),
  prix_fcfa numeric(12, 2) not null check (prix_fcfa >= 0),
  prix_eur numeric(12, 2) not null check (prix_eur >= 0),
  prix_usd numeric(12, 2) not null check (prix_usd >= 0),
  remise_annuelle_pct numeric(5, 2) not null default 20
    check (remise_annuelle_pct >= 0 and remise_annuelle_pct <= 100),
  nb_agents int not null default 1 check (nb_agents >= 0),
  messages_inclus int not null default 0 check (messages_inclus >= 0),
  emails_inclus int not null default 0 check (emails_inclus >= 0),
  features text[] not null default '{}',
  populaire boolean not null default false,
  actif boolean not null default true,
  ordre int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.pricing_plans enable row level security;

drop policy if exists pricing_plans_public_read on public.pricing_plans;
create policy pricing_plans_public_read on public.pricing_plans
  for select to anon, authenticated using (actif = true);

drop policy if exists pricing_plans_admin on public.pricing_plans;
create policy pricing_plans_admin on public.pricing_plans
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Seed des 3 forfaits Phase 1 (idempotent).
insert into public.pricing_plans
  (code, nom, prix_mad, prix_fcfa, prix_eur, prix_usd, remise_annuelle_pct,
   nb_agents, messages_inclus, emails_inclus, features, populaire, actif, ordre)
values
  (
    'starter', 'Starter', 390, 25000, 39, 39, 20,
    1, 1500, 0,
    array[
      '1 agent IA au choix : Chatbot site web ou Cerveau d''entreprise (RAG, web ou Telegram)',
      '1 500 messages / mois',
      'Base de connaissances privée (RAG)',
      'Mise en ligne en 48h ouvrées',
      'Support par e-mail'
    ],
    false, true, 1
  ),
  (
    'business', 'Business', 890, 55000, 89, 89, 20,
    3, 5000, 1000,
    array[
      '3 agents Phase 1 : Chatbot site web + Cerveau d''entreprise (RAG web/Telegram) + Prospection B2B (e-mail)',
      '5 000 messages + 1 000 e-mails / mois',
      'Base RAG : 100 documents',
      'CRM leads et statistiques',
      'Relances automatiques',
      'Support prioritaire'
    ],
    true, true, 2
  ),
  (
    'scale', 'Scale', 1790, 115000, 179, 179, 20,
    3, 20000, 5000,
    array[
      '3 agents Phase 1 multi-sites / multi-équipes',
      '20 000 messages + 5 000 e-mails / mois',
      'Base RAG étendue',
      'Multi-clients / multi-équipes',
      'Accompagnement mensuel',
      'Support dédié'
    ],
    false, true, 3
  )
on conflict (code) do update set
  nom = excluded.nom,
  prix_mad = excluded.prix_mad,
  prix_fcfa = excluded.prix_fcfa,
  prix_eur = excluded.prix_eur,
  prix_usd = excluded.prix_usd,
  remise_annuelle_pct = excluded.remise_annuelle_pct,
  nb_agents = excluded.nb_agents,
  messages_inclus = excluded.messages_inclus,
  emails_inclus = excluded.emails_inclus,
  features = excluded.features,
  populaire = excluded.populaire,
  actif = excluded.actif,
  ordre = excluded.ordre;

-- ----------------------------------------------------------------------------
--  2. ABONNEMENTS
-- ----------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  plan_id text not null references public.pricing_plans(code)
    on update cascade on delete restrict,
  billing text not null default 'mensuel' check (billing in ('mensuel', 'annuel')),
  montant numeric(12, 2) not null default 0 check (montant >= 0),
  devise text not null default 'MAD',
  provider text,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'failed')),
  starts_at timestamptz,
  expires_at timestamptz,
  reminder_sent boolean not null default false,
  reminder_j0_sent boolean not null default false,
  payment_ref text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_tenant_idx on public.subscriptions(tenant_id);
create index if not exists subscriptions_status_idx on public.subscriptions(status);
create index if not exists subscriptions_expires_idx on public.subscriptions(expires_at);

drop trigger if exists subscriptions_touch_updated_at on public.subscriptions;
create trigger subscriptions_touch_updated_at
  before update on public.subscriptions
  for each row execute function public.touch_updated_at();

alter table public.subscriptions enable row level security;

-- Le propriétaire du tenant (ou un admin via agence_possede_tenant) gère ses abonnements.
drop policy if exists subscriptions_owner on public.subscriptions;
create policy subscriptions_owner on public.subscriptions
  for all to authenticated
  using (public.agence_possede_tenant(tenant_id))
  with check (public.agence_possede_tenant(tenant_id));

-- Les admins voient et gèrent tous les abonnements.
drop policy if exists subscriptions_admin on public.subscriptions;
create policy subscriptions_admin on public.subscriptions
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
--  3. LISTE D'ATTENTE VIP (agents Meta : Instagram / WhatsApp)
-- ----------------------------------------------------------------------------
create table if not exists public.waitlist_meta (
  id uuid primary key default gen_random_uuid(),
  nom text,
  email text not null,
  telephone text,
  entreprise text,
  source text,
  statut text not null default 'waitlist',
  created_at timestamptz not null default now()
);

-- Un seul enregistrement par e-mail (l'Edge agence-waitlist répond OK au doublon).
create unique index if not exists waitlist_meta_email_unique
  on public.waitlist_meta (lower(email));

alter table public.waitlist_meta enable row level security;

-- Insertion publique (site / anon) : uniquement un enregistrement en attente.
drop policy if exists waitlist_meta_public_insert on public.waitlist_meta;
create policy waitlist_meta_public_insert on public.waitlist_meta
  for insert to anon, authenticated
  with check (statut = 'waitlist' and char_length(email) between 5 and 160);

-- Lecture et gestion réservées aux admins (service_role contourne la RLS).
drop policy if exists waitlist_meta_admin on public.waitlist_meta;
create policy waitlist_meta_admin on public.waitlist_meta
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

comment on table public.pricing_plans is 'Catalogue public Studio Agence — forfaits Phase 1 (Starter/Business/Scale).';
comment on table public.subscriptions is 'Abonnements Studio Agence : montant = total encaissé (annuel = 12 × mensuel × 0,80).';
comment on table public.waitlist_meta is 'Liste d''attente VIP des agents Meta (Instagram/WhatsApp) — hors forfaits.';

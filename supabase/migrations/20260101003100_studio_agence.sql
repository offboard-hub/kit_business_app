-- ============================================================================
--  e-booklive — STUDIO AGENCE (AI Automation Agency) — nouveau schéma multi-tenant
--  15/12/2026 : remplace l'ancien Studio Live (archivé en legacy_*).
-- ============================================================================

create extension if not exists vector;

-- ----------------------------------------------------------------------------
--  ARCHIVAGE de l'ancien Studio Live (les données sont conservées, plus lues)
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
  anciens text[] := array[
    'studio_live_sessions', 'studio_live_messages', 'studio_subscriptions',
    'studio_guides', 'studio_trials', 'live_subscriptions',
    'questions_sans_reponse', 'live_chat_state'
  ];
begin
  foreach t in array anciens loop
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t)
       and not exists (select 1 from information_schema.tables where table_schema='public' and table_name='legacy_'||t) then
      execute format('alter table public.%I rename to %I', t, 'legacy_'||t);
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
--  CATALOGUE PUBLIC (agents + offres)
-- ----------------------------------------------------------------------------
create table if not exists public.agence_catalog (
  agent_key text primary key,
  nom text not null,
  promesse text not null,
  description text not null,
  canal text not null,
  livrables text[] not null default '{}',
  icone text default '🤖',
  ordre int not null default 0,
  actif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.agence_plans (
  code text primary key,
  nom text not null,
  prix_mad int not null,
  prix_usd int not null,
  nb_agents int not null,
  nb_canaux int not null,
  conversations int,
  features text[] not null default '{}',
  populaire boolean not null default false,
  ordre int not null default 0,
  actif boolean not null default true,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
--  TENANTS / CLIENTS
-- ----------------------------------------------------------------------------
create table if not exists public.agence_tenants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  slug text unique,
  nom_entreprise text not null,
  email text not null,
  telephone text,
  pays text not null default 'MA',
  secteur text,
  site_web text,
  plan text not null default 'essentiel',
  statut text not null default 'essai' check (statut in ('essai','actif','suspendu','annule')),
  objectif text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agence_agents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent_key text not null references public.agence_catalog(agent_key),
  nom text not null,
  statut text not null default 'actif' check (statut in ('actif','pause','brouillon')),
  webhook_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, agent_key)
);

-- Clés API des clients (BYOK) : jamais exposées au client, service_role uniquement.
create table if not exists public.agence_channels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent_id uuid references public.agence_agents(id) on delete cascade,
  canal text not null check (canal in ('web','whatsapp','instagram','telegram','email','google_places','twilio')),
  external_id text,
  config jsonb not null default '{}'::jsonb,
  statut text not null default 'inactif' check (statut in ('inactif','actif','erreur')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, agent_id, canal)
);

-- ----------------------------------------------------------------------------
--  MÉMOIRE / RAG
-- ----------------------------------------------------------------------------
create table if not exists public.agence_knowledge (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent_id uuid references public.agence_agents(id) on delete set null,
  titre text not null,
  contenu text not null,
  source text,
  tags text[] not null default '{}',
  embedding vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agence_knowledge_tenant_idx on public.agence_knowledge(tenant_id);

-- ----------------------------------------------------------------------------
--  CONVERSATIONS & MESSAGES (web, WhatsApp, Instagram, Telegram, email, démo)
-- ----------------------------------------------------------------------------
create table if not exists public.agence_conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent_id uuid references public.agence_agents(id) on delete set null,
  canal text not null default 'web' check (canal in ('web','whatsapp','instagram','telegram','email','demo')),
  external_id text,
  contact_nom text,
  contact_email text,
  contact_telephone text,
  statut text not null default 'ouverte' check (statut in ('ouverte','en_cours','qualifiee','fermee')),
  resume text,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists agence_conversations_external_idx
  on public.agence_conversations(tenant_id, canal, external_id)
  where external_id is not null;
create index if not exists agence_conversations_tenant_idx on public.agence_conversations(tenant_id, last_message_at desc);

create table if not exists public.agence_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.agence_conversations(id) on delete cascade,
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  contenu text not null,
  tokens int,
  created_at timestamptz not null default now()
);
create index if not exists agence_messages_conversation_idx on public.agence_messages(conversation_id, created_at);

-- ----------------------------------------------------------------------------
--  LEADS & ABONNEMENTS & USAGE
-- ----------------------------------------------------------------------------
create table if not exists public.agence_leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.agence_tenants(id) on delete set null,
  agent_id uuid references public.agence_agents(id) on delete set null,
  nom text,
  email text,
  telephone text,
  entreprise text,
  besoin text,
  statut text not null default 'nouveau' check (statut in ('nouveau','contacte','qualifie','rendez_vous','client','perdu')),
  score int not null default 0,
  source text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists agence_leads_tenant_idx on public.agence_leads(tenant_id, created_at desc);

create table if not exists public.agence_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  plan text not null default 'essentiel',
  montant numeric(10,2) not null default 0,
  devise text not null default 'MAD',
  statut text not null default 'essai' check (statut in ('essai','en_attente','actif','suspendu','annule')),
  provider text,
  payment_ref text,
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.agence_usage (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.agence_tenants(id) on delete cascade,
  agent_id uuid references public.agence_agents(id) on delete set null,
  type text not null,
  quantite int not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
--  RLS
-- ----------------------------------------------------------------------------
alter table public.agence_catalog enable row level security;
alter table public.agence_plans enable row level security;
alter table public.agence_tenants enable row level security;
alter table public.agence_agents enable row level security;
alter table public.agence_channels enable row level security;
alter table public.agence_knowledge enable row level security;
alter table public.agence_conversations enable row level security;
alter table public.agence_messages enable row level security;
alter table public.agence_leads enable row level security;
alter table public.agence_subscriptions enable row level security;
alter table public.agence_usage enable row level security;

drop policy if exists agence_catalog_public_read on public.agence_catalog;
create policy agence_catalog_public_read on public.agence_catalog for select to anon, authenticated using (actif = true);
drop policy if exists agence_plans_public_read on public.agence_plans;
create policy agence_plans_public_read on public.agence_plans for select to anon, authenticated using (actif = true);

drop policy if exists agence_tenants_owner on public.agence_tenants;
create policy agence_tenants_owner on public.agence_tenants for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- Helper : l'utilisateur possède-t-il le tenant ?
create or replace function public.agence_possede_tenant(p_tenant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.agence_tenants t
    where t.id = p_tenant and (t.user_id = auth.uid() or public.is_admin())
  );
$$;
grant execute on function public.agence_possede_tenant(uuid) to authenticated;

drop policy if exists agence_agents_owner on public.agence_agents;
create policy agence_agents_owner on public.agence_agents for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_channels_owner on public.agence_channels;
create policy agence_channels_owner on public.agence_channels for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_knowledge_owner on public.agence_knowledge;
create policy agence_knowledge_owner on public.agence_knowledge for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_conversations_owner on public.agence_conversations;
create policy agence_conversations_owner on public.agence_conversations for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_messages_owner on public.agence_messages;
create policy agence_messages_owner on public.agence_messages for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_leads_owner on public.agence_leads;
create policy agence_leads_owner on public.agence_leads for all to authenticated
  using (tenant_id is not null and public.agence_possede_tenant(tenant_id)) with check (tenant_id is not null and public.agence_possede_tenant(tenant_id));

drop policy if exists agence_subscriptions_owner on public.agence_subscriptions;
create policy agence_subscriptions_owner on public.agence_subscriptions for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

drop policy if exists agence_usage_owner on public.agence_usage;
create policy agence_usage_owner on public.agence_usage for all to authenticated
  using (public.agence_possede_tenant(tenant_id)) with check (public.agence_possede_tenant(tenant_id));

-- ----------------------------------------------------------------------------
--  SEED catalogue 5 agents + 3 plans
-- ----------------------------------------------------------------------------
insert into public.agence_catalog (agent_key, nom, promesse, description, canal, livrables, icone, ordre) values
('chatbot_site','Agent Chatbot Site Web','Vendez et répondez à vos visiteurs 24h/24.','Un widget discret collé sur Shopify, YouCan Pay, WordPress ou votre site : il accueille, recommande, répond sur la livraison et capture les commandes.','Site web',array['Widget <script> clé en main','Base de connaissances produits & FAQ','Capture des commandes et leads','Transfert WhatsApp si besoin'],'💬',1),
('instagram_dm','Agent Instagram DM & Commentaires','Répondez à chaque commentaire, vendez en DM.','Connecté à votre compte Instagram Pro : réponses instantanées aux commentaires, qualification des prospects en MP et conclusion de la vente.','Instagram',array['Connexion Instagram Pro','Réponses aux commentaires & DM','Qualification des prospects','Relances automatiques'],'📸',2),
('whatsapp','Agent Commercial & Support WhatsApp','Darija, français, arabe : votre équipe commerciale 24h/24.','Connecté à votre numéro WhatsApp Business (Meta / Twilio / BYOK) : catalogue, réponses aux questions, confirmation des commandes COD et prise de rendez-vous.','WhatsApp',array['Catalogue et fiches produits','Darija / français / arabe / anglais','Commandes COD et rendez-vous','Escalade vers un humain'],'🟢',3),
('prospection_b2b','Agent Prospection & Qualification B2B','Trouvez, contactez et qualifiez vos prospects pendant que vous dormez.','Trouve des prospects locaux (Google Places), envoie des e-mails personnalisés via Resend/Gmail et gère les réponses jusqu’au rendez-vous.','E-mail & prospection',array['Extraction de prospects locaux','E-mails personnalisés','Relances et gestion des réponses','Rendez-vous dans votre agenda'],'🎯',4),
('cerveau_entreprise','Agent Interne « Cerveau d’Entreprise »','Vos procédures, tarifs et PDF répondent pour vous.','Un assistant privé (Telegram ou espace web sécurisé) connecté à votre base de connaissances : il forme les nouveaux recrutés et répond aux questions des équipes.','Telegram / Web privé',array['Base RAG (PDF, tarifs, procédures)','Bot Telegram privé ou web','Réponses sourcées','Onboarding des nouveaux employés'],'🧠',5)
on conflict (agent_key) do update set nom=excluded.nom, promesse=excluded.promesse, description=excluded.description, canal=excluded.canal, livrables=excluded.livrables, icone=excluded.icone, ordre=excluded.ordre;

insert into public.agence_plans (code, nom, prix_mad, prix_usd, nb_agents, nb_canaux, conversations, features, populaire, ordre) values
('essentiel','Essentiel',990,99,1,1,500,array['1 agent IA au choix','1 canal (web, WhatsApp ou Instagram)','500 conversations / mois','Base de connaissances : 20 documents','Mise en ligne en 48h ouvrées','Support WhatsApp'],false,1),
('pro','Pro',1990,199,3,3,2000,array['3 agents IA au choix','3 canaux connectés','2 000 conversations / mois','Base RAG : 100 documents','CRM leads et statistiques','Relances automatiques','Support prioritaire'],true,2),
('agence','Agence',3900,390,5,5,6000,array['Les 5 agents IA','Tous les canaux disponibles','6 000 conversations / mois','Base RAG étendue','Multi-clients / multi-équipes','Accompagnement et optimisation mensuelle','Support dédié'],false,3)
on conflict (code) do update set nom=excluded.nom, prix_mad=excluded.prix_mad, prix_usd=excluded.prix_usd, nb_agents=excluded.nb_agents, nb_canaux=excluded.nb_canaux, conversations=excluded.conversations, features=excluded.features, populaire=excluded.populaire, ordre=excluded.ordre;

-- Tenant de support « Studio Agence » (utilisé par l'agent WhatsApp d'aide)
insert into public.agence_tenants (slug, nom_entreprise, email, pays, plan, statut, objectif)
values ('studio-agence','Studio Agence','bonjour@e-booklive.offboard-hub.com','MA','agence','actif','Support et questions récurrentes des clients')
on conflict (slug) do nothing;

insert into public.agence_agents (tenant_id, agent_key, nom, statut)
select t.id, 'whatsapp', 'Assistant Studio Agence', 'actif'
from public.agence_tenants t where t.slug='studio-agence'
on conflict (tenant_id, agent_key) do nothing;

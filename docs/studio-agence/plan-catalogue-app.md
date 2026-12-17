# Studio Agence — Catalogue 3 niveaux, RDV/Devis, Espace client `/app` — Plan & schéma (À VALIDER)

> Statut : **proposition, aucun code ni migration exécutés**. Ce document répond à la demande « montre-moi le plan des écrans et le schéma, puis attends ma validation ».
> Aide demandée à OpenRouter (`openai/gpt-oss-20b`) pour la revue d'architecture ; ses erreurs SQL (INHERITS sur table existante, enums accentués, doublons clients) ont été corrigées ci-dessous.

## 0. Ce qui existe et reste intact

- **Paiement existant des 3 agents** : `pricing_plans` (Starter/Business/Scale), `agence-checkout`, `youcanpay-webhook`, `saspay-webhook`, `agence-subscription-cron`, `agence-chat`, `agence-prospection`, `agence-portal`. **Non modifié.**
- **Tenants** : `agence_tenants` (id, slug, nom_entreprise, email, telephone, ville, pays, secteur, site_web, plan, statut, widget_key, telegram_link_code, telegram_chat_id…), `agence_agents`, `agence_knowledge`, `agence_channels`, `agence_leads`, `agence_conversations`, `agence_messages`, `agence_prospects`, `agence_subscriptions`.
- **Admin** : `/admin` (`web/admin-dashboard.html` + Edge `admin-stats`), `profiles.is_admin`, login magique/mot de passe.
- **Auth Supabase** : magic link OTP opérationnel (Resend), redirect URLs configurées. L'ancien `/google/oauth` demande Gmail/Drive/Calendar/Sheets/Search Console : **il reste réservé aux intégrations**, pas à la connexion.
- **Espace client léger** actuel : `/studio-agence/espace?key=widget_key` (snippet, Telegram, leads, connaissances).

## 1. Décisions d'architecture proposées

| Sujet | Proposition | Pourquoi |
|---|---|---|
| Clients multi-tenant | **`agence_tenants` = clients** ; `client_id = agence_tenants.id` partout (`members`, `tickets`, `usage_counters`, `audit_log`, `client_sources`, `agent_configs`…) | Une seule source de vérité, pas de duplication ni de migration des abonnements/agents existants |
| Admin plateforme | `profiles.is_admin` (existant) + helper `est_admin_plateforme()` ; `/admin` | Déjà vérifié côté serveur et en RLS |
| Leads | Nouvelle table **`leads`** (unifiée) : liste d'attente, démo, contact ; `waitlist_options.lead_id`, `appointments.lead_id`, `quotes.lead_id` | Permet la fiche lead 360° et l'entonnoir demandés, sans casser `agence_leads` |
| Catalogue | `catalog_items` : 1 ligne « base » par agent (`niveau='essentiel'`, `prix_base`) + options (`connecte` = supplément `prix_mensuel`, `sur_mesure` = liste d'attente) | Total = base + suppléments cochés ; prix 100 % éditables admin |
| Paiement devis | **Parcours séparé** : `quotes` + `quote_payments` ; mêmes passerelles (YouCan/SasPay) et mêmes webhooks, branches dédiées par `metadata.quote_payment_id` | Ne touche pas au checkout des agents |
| Espace client | `/app` (nouveau, Auth magic link / Google basique) ; `/studio-agence/espace?key=` conservé comme raccourci « snippet + Telegram » ou redirigé | Migration progressive, aucun client actuel cassé |
| Alertes | Edge `notify-admin` + table `telegram_outbox` (retry) ; déclencheurs DB webhooks **ou** n8n ; résumé 18h Maroc via timer/n8n | Fiable, journalisé, rejouable |
| Multi-langue | Colonnes `lang` + libellés FR d'abord ; structure prête EN/AR (Phase 2) | Répond au principe « structure prête » |

## 2. Schéma SQL (brouillon à valider — non exécuté)

### 2.1 Catalogue & liste d'attente

```sql
-- catalog_items : prix éditables admin, aucun prix codé en dur
create table catalog_items (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  niveau text not null check (niveau in ('essentiel','connecte','sur_mesure')),
  nom text not null,
  description text,
  prix_base numeric(12,2),          -- prix de base (ligne niveau='essentiel')
  prix_mensuel numeric(12,2),       -- supplément mensuel (options connecte)
  devise text not null default 'MAD' check (devise in ('MAD','EUR','USD','FCFA','XAF')),
  statut text not null default 'liste_attente' check (statut in ('disponible','liste_attente')),
  ordre int not null default 0,
  actif boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent, niveau, nom)
);
-- Contrainte métier : une option 'disponible' doit avoir un prix ; base disponible => prix_base > 0.
-- Un prix NULL = « sur devis » (affiché tel quel, jamais inventé).

create table leads (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('waitlist','demo','contact','appointment')),
  email text not null,
  nom text, entreprise text, telephone text,
  consentement boolean not null default false,
  message text,
  statut text not null default 'nouveau'
    check (statut in ('nouveau','contacte','rdv_planifie','devis_envoye','paye','perdu')),
  lang text not null default 'fr',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on leads (lower(email));
create index on leads (statut, created_at desc);

create table waitlist_options (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lead_id uuid references leads(id) on delete set null,
  email text not null,
  nom text, entreprise text, telephone text,
  option_id uuid not null references catalog_items(id) on delete restrict,
  budget_mensuel text not null
    check (budget_mensuel in ('<500','500-1500','1500-3000','>3000')),
  message text,
  consentement boolean not null check (consentement = true),
  statut text not null default 'nouveau' check (statut in ('nouveau','contacte','converti')),
  ip_hash text,                     -- SHA-256(IP + sel), jamais l'IP en clair
  source text not null default 'site',
  updated_at timestamptz not null default now()
);
create unique index waitlist_unique_email_option on waitlist_options (lower(email), option_id);
create index waitlist_rate_idx on waitlist_options (ip_hash, created_at desc);
create index waitlist_option_idx on waitlist_options (option_id, created_at desc);

-- Réglages admin (seuil, lien agenda, conditions par défaut…)
create table admin_settings (
  cle text primary key,
  valeur jsonb not null,
  updated_at timestamptz not null default now()
);
-- seed : ('seuil_interet', '10'), ('lien_agenda', '""') — le reste à valider
```

RLS :
- `catalog_items` : `select` public (anon + authenticated) uniquement `actif = true` ; `all` admin.
- `waitlist_options` : `insert` anon/authenticated **uniquement** avec `consentement = true` ; **aucun select anon** ; select/update/delete admin. Anti-spam : Edge `waitlist-submit` (honeypot, rate-limit par IP hash, doublon) + index unique ; la policy d'insert reste testable en direct (test « insertion publique OK, lecture publique refusée »).
- `leads`, `admin_settings` : admin uniquement (webhooks/Edge en service_role).

### 2.2 Rendez-vous, devis, paiements (parcours séparé)

```sql
create table appointments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete set null,
  date timestamptz not null,
  statut text not null default 'planifie' check (statut in ('planifie','effectue','annule')),
  source text not null default 'calcom' check (source in ('calcom','calendly','manuel')),
  external_event_id text unique,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  numero text unique not null,
  lead_id uuid not null references leads(id) on delete restrict,
  description text not null,
  montant numeric(12,2) not null check (montant > 0),
  devise text not null check (devise in ('MAD','EUR','USD','FCFA','XAF')),
  zone text,                                  -- MA / FCFA / EUR / USD
  passerelle text not null check (passerelle in ('youcan','saspay')),
  option_ids uuid[] not null default '{}',
  acompte_pourcentage int not null default 0 check (acompte_pourcentage between 0 and 100),
  conditions text,                            -- périmètre, délai, inclus, remboursement
  lien_paiement text,
  token uuid unique not null default gen_random_uuid(),
  validite timestamptz,
  statut text not null default 'brouillon' check (statut in ('brouillon','envoye','paye','expire')),
  envoye_at timestamptz, paye_at timestamptz,
  reminder_j3_sent boolean not null default false,
  reminder_j7_sent boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotes_lead_idx on quotes (lead_id, created_at desc);

create table quote_payments (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references quotes(id) on delete cascade,
  type text not null check (type in ('acompte','solde','unique')),
  montant numeric(12,2) not null check (montant > 0),
  devise text not null,
  passerelle text not null check (passerelle in ('youcan','saspay')),
  statut text not null default 'pending' check (statut in ('pending','paid','failed','expired')),
  provider_ref text,                          -- session/token/transaction id
  checkout_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (quote_id, type),                    -- 1 acompte + 1 solde max
  unique (passerelle, provider_ref)
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references agence_tenants(id) on delete set null,
  quote_id uuid references quotes(id) on delete set null,
  numero text unique not null,
  montant numeric(12,2) not null, devise text not null,
  pdf_path text, emis_at timestamptz not null default now()
);
```

- Statuts devis : les 4 demandés (`brouillon|envoye|paye|expire`) ; en cas d'acompte, le devis reste `envoye` et `quote_payments` porte `acompte paid` / `solde pending` ; un champ dérivé `paye` passe quand solde payé. **(À valider : ajouter `acompte_paye` ou garder 4 statuts + paiements ?)**
- Webhooks signés existants (`youcanpay-webhook`, `saspay-webhook`) : branche ajoutée pour `quote_payments` (idempotence via `provider_ref` + `statut`), vérification montant/devise, reçu PDF + Resend + Telegram.
- Devis public : `/devis?token=<uuid>` → Edge `quote-public` (retourne description, montant, conditions, lien de paiement, acompte/solde ; **jamais** les données internes/lead).
- Relances : Edge `quote-reminders` (timer/n8n) J+3 et J+7 ; expiration à `validite` → `expire` + Telegram.
- RLS : admin plateforme seulement pour `appointments`, `quotes`, `quote_payments`, `invoices` ; webhooks/paiement en service_role ; lecture publique via Edge par token.

### 2.3 Espace client `/app` (Phase 1)

Tables (toutes avec **`client_id uuid references agence_tenants(id)`**, RLS activée) :

```sql
create table members (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references agence_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'membre' check (role in ('owner','admin','membre')),
  statut text not null default 'actif' check (statut in ('invite','actif','retire')),
  invited_email text,
  created_at timestamptz not null default now(),
  unique (client_id, user_id)
);

create table client_profiles (
  client_id uuid primary key references agence_tenants(id) on delete cascade,
  outils text[] not null default '{}',       -- Q1 : quels outils ?
  documents text[] not null default '{}',    -- Q2 : où sont vos documents ?
  canaux text[] not null default '{}',       -- Q3 : comment contactez-vous vos clients ?
  lang text not null default 'fr' check (lang in ('fr','en','ar')),
  completed_at timestamptz
);

create table agent_configs (
  client_id uuid not null references agence_tenants(id) on delete cascade,
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  config jsonb not null default '{}'::jsonb,
  -- chatbot: couleurs, nom, message_accueil, whatsapp_transfert, actif
  -- prospection: secteurs[], villes[], quota_mensuel, modeles{}, signatures
  -- cerveau: collections_ids[], invitation_active
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (client_id, agent)
);

create table knowledge_collections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references agence_tenants(id) on delete cascade,
  nom text not null, description text, created_at timestamptz not null default now()
);
alter table agence_knowledge add column if not exists collection_id uuid references knowledge_collections(id) on delete set null;
create table collection_access (
  collection_id uuid references knowledge_collections(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  primary key (collection_id, user_id)
);

create table client_sources (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references agence_tenants(id) on delete cascade,
  type text not null check (type in ('pdf','docx','xlsx','txt','url','drive')),
  nom text not null, url text, storage_path text, taille int, statut text not null default 'en_cours' check (statut in ('en_cours','indexe','echec')),
  erreur text, collection_id uuid references knowledge_collections(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table telegram_invites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references agence_tenants(id) on delete cascade,
  code text unique not null,
  expire_at timestamptz, used_at timestamptz, used_by_chat_id text,
  created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
-- les chats liés restent dans agence_channels (canal='telegram', tenant_id, external_id=chat_id)
-- + invalider l'ancien code agence_tenants.telegram_link_code pour les nouveaux liens à usage unique

create table prospect_replies (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references agence_tenants(id) on delete cascade,
  prospect_id uuid references agence_prospects(id) on delete set null,
  contenu text, recu_at timestamptz default now()
);
create table unsubscribes (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references agence_tenants(id) on delete cascade,
  email text not null, created_at timestamptz default now(), unique (client_id, lower(email))
);

create table tickets (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references agence_tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  sujet text not null, message text not null, statut text not null default 'ouvert' check (statut in ('ouvert','en_cours','ferme')),
  priorite text not null default 'normale' check (priorite in ('basse','normale','haute')),
  created_at timestamptz default now(), updated_at timestamptz default now()
);

create table usage_counters (
  client_id uuid not null references agence_tenants(id) on delete cascade,
  periode date not null,               -- 1er du mois
  agent text not null check (agent in ('chatbot_site','prospection_b2b','cerveau_entreprise')),
  messages int not null default 0, documents int not null default 0, places_requests int not null default 0, emails int not null default 0,
  primary key (client_id, periode, agent)
);

create table audit_log (
  id bigint generated always as identity primary key,
  client_id uuid references agence_tenants(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  action text not null, cible text, details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_client_idx on audit_log (client_id, created_at desc);

create table data_exports (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references agence_tenants(id) on delete cascade,
  statut text not null default 'en_cours' check (statut in ('en_cours','pret','echec')), fichier_path text, created_at timestamptz default now()
);
create table deletion_requests (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references agence_tenants(id) on delete cascade,
  demande_par uuid references auth.users(id), statut text not null default 'en_attente' check (statut in ('en_attente','traite','annule')), created_at timestamptz default now(), traite_at timestamptz
);
```

Helpers RLS (security definer, search_path fixé) :
```sql
create or replace function public.est_admin_plateforme() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;
create or replace function public.est_membre(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.client_id = p_client and m.user_id = auth.uid() and m.statut = 'actif');
$$;
create or replace function public.est_admin_client(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.client_id = p_client and m.user_id = auth.uid() and m.statut = 'actif' and m.role in ('owner','admin'));
$$;
```
Politiques types :
- `members` : select si `est_membre(client_id) or est_admin_plateforme()` ; insert/update/delete si `est_admin_client(client_id) or est_admin_plateforme()` ; **trigger** : impossible de retirer/randre le dernier `owner` ; un `owner` ne peut pas se retirer lui-même sans nommer un autre owner.
- `agent_configs`, `client_sources`, `knowledge_collections`, `collection_access`, `telegram_invites`, `prospect_replies`, `unsubscribes`, `data_exports`, `deletion_requests` : **lecture** membres ; **écriture** `owner/admin` (ou platform admin) ; `usage_counters`, `tickets`, `audit_log` : lecture membres (audit : owner/admin uniquement), insert tickets par membre, audit en service_role/append-only.
- `agence_knowledge` : lecture/écriture selon `est_membre(client_id)` ou `est_admin_client` ; l'accès par collection filtré via `collection_access` (owner/admin voient tout ; membre voit collections autorisées + documents sans collection ? **à préciser**).
- `client_profiles` : lecture membres ; écriture owner/admin ou premier onboarding par tout membre (Edge `client-profile`).
- Toutes les tables : `enable row level security` ; **aucune policy anon** sauf `catalog_items` (select actif) et `waitlist_options` (insert). Tests d'isolation client A/B obligatoires.

### 2.4 Alertes Telegram

```sql
create table telegram_outbox (
  id bigint generated always as identity primary key,
  kind text not null,                 -- waitlist_new | quote_sent | quote_paid | quote_expired | ticket_new | daily_summary
  payload jsonb not null,             -- ids + champs utiles (option, entreprise, budget, email, lien admin)
  statut text not null default 'pending' check (statut in ('pending','sent','failed')),
  attempts int not null default 0, last_error text,
  next_retry_at timestamptz, created_at timestamptz default now(), sent_at timestamptz
);
```
- Edge `notify-admin` : lit l'outbox, envoie via Telegram Bot API (`TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID`), 3 tentatives exponentielles (1 min, 5 min, 30 min), journal d'erreurs sans PII inutile.
- Déclencheurs : **Database Webhooks Supabase** sur `waitlist_options` (INSERT), `tickets` (INSERT), `quotes` (UPDATE statut), `appointments` (INSERT) → Edge `notify-admin` ; **ou** workflow n8n équivalent (fourni en JSON). Recommandation : DB webhooks → Edge + outbox (plus simple, idempotent).
- Résumé quotidien 18h Maroc : Edge `admin-daily-summary` appelée par timer/n8n ; nouvelles demandes du jour, total par option, options proches du seuil (>= 80 % du seuil) ; réutilise `telegram_outbox`.
- **`ADMIN_TELEGRAM_CHAT_ID` à fournir** (ou : envoyer `/start` au bot `@StudiaAgentIAMaroc_bot` depuis ton compte, puis je récupère le chat_id via `getUpdates` ; à faire à l'étape 3).

### 2.5 Edge Functions / webhooks / crons

| Function | Rôle | Auth |
|---|---|---|
| `waitlist-submit` | honeypot, rate-limit IP (hash), doublon email/option, crée lead + waitlist, alerte | public, CORS |
| `appointment-webhook` | Cal.com/Calendly (signature), upsert appointment, lead → `rdv_planifie`, alerte | signature agenda |
| `quote-create` / `quote-send` | admin : créer/prévisualiser/envoyer devis, lien unique, Resend, statut `envoye`, alerte | JWT admin |
| `quote-pay` | public par token : acompte/solde, crée `quote_payments` + session YouCan/SasPay | token devis |
| webhooks YouCan/SasPay | branche `quote_payments` signée, idempotente, reçu PDF + email + alerte | signature |
| `quote-reminders` | J+3/J+7 + expiration | cron key |
| `receipt-pdf` | génère le reçu PDF (pdf-lib) et l'envoie | interne |
| `notify-admin` / `admin-daily-summary` | Telegram + retry / résumé 18h | cron/DB webhook |
| `client-*` (app) | onboarding, invitation membre, sources, export/suppression, tickets | JWT + RLS |
| `admin-catalog` | CRUD `catalog_items`, seuil, devis, statuts | JWT admin |

## 3. Plan des écrans (maquettes simples)

### 3.1 Site public — `/studio-agence` (refonte hiérarchie)
```
┌──────────────────────────────────────────────────────────────┐
│ e-booklive · Studio Agence        Agents  Tarifs  Démo  FAQ  │
├──────────────────────────────────────────────────────────────┤
│  [eyebrow] Agents IA pour PME au Maroc & à l'international   │
│  H1 : Votre équipe IA, prête à travailler.                  │
│  Bénéfice 1 phrase : répondez 24h/24, prospectez et         │
│  centralisez vos connaissances — sans recruter.               │
│  [ Demander une démo ]  [ Réserver un rendez-vous ]          │
│  (pas de chiffre/avis/logo inventé)                          │
├──────────────────────────────────────────────────────────────┤
│  NOS 3 AGENTS                                               │
│  ┌────────────┐ ┌────────────┐ ┌────────────┐               │
│  │ Chatbot    │ │ Prospection│ │ Cerveau    │               │
│  │ site web   │ │ B2B        │ │ d'entreprise│              │
│  │ 1 phrase   │ │ 1 phrase   │ │ 1 phrase   │               │
│  │ [Voir]     │ │ [Voir]     │ │ [Voir]     │               │
│  └────────────┘ └────────────┘ └────────────┘               │
├──────────────────────────────────────────────────────────────┤
│  NIVEAUX & PRIX (par agent, onglets ou accordéon)            │
│  ┌ Chatbot site ──────────────────────────────────────────┐  │
│  │ ● Essentiel : [prix base admin]                        │  │
│  │   ☐ Connecté — Drive/Agenda compte de service  +[prix]│  │
│  │   ☐ Connecté — Notion                            +[prix]│  │
│  │   ☐ Connecté — Microsoft 365 (consentement admin) +[prix]│ │
│  │   ○ Sur mesure — Gmail/Drive complet/agenda bidir.     │  │
│  │        [ Bientôt disponible — Rejoindre la liste VIP ] │  │
│  │   TOTAL estimé : [base + options cochées] / mois      │  │
│  │   [ Demander une démo ]                                │  │
│  └────────────────────────────────────────────────────────┘  │
│  (idem Prospection B2B / Cerveau d'entreprise)               │
├──────────────────────────────────────────────────────────────┤
│  COMMENT ÇA MARCHE — 3 étapes                                │
│  1. Vous réservez un créneau (lien Cal.com/Calendly)         │
│  2. On cadre votre besoin et on vous envoie un devis         │
│  3. Vous payez en ligne (YouCan/SasPay) et votre agent démarre│
├──────────────────────────────────────────────────────────────┤
│  DÉMO AWA (chat en direct)                                   │
├──────────────────────────────────────────────────────────────┤
│  FAQ : sécurité des données · hébergement · langues ·        │
│  intégrations · résiliation · loi 09-08                      │
├──────────────────────────────────────────────────────────────┤
│  CONTACT / WhatsApp · mentions légales · confidentialité     │
│  CGV · sitemap · copyright                                   │
└──────────────────────────────────────────────────────────────┘
```
- **Mobile d'abord** : hero condensé, agents en carrousel vertical, niveau en accordéon, total sticky en bas, CTA plein écran.
- **Liste d'attente** : modale depuis une option `sur_mesure` (ou `connecte` non dispo) :
  ```
  ┌ Liste d'attente — [option] ────────────────────────┐
  │ Bientôt disponible (aucune date promise)             │
  │ Nom* · E-mail* · Entreprise* · Téléphone (optionnel)│
  │ Budget mensuel* : ○ <500 ○ 500-1500 ○ 1500-3000 ○ >3000 MAD │
  │ Message (optionnel)                                  │
  │ ☐ J'accepte d'être contacté au sujet de cette option │
  │   (politique de confidentialité)                     │
  │ [ Rejoindre la liste d'attente ]   [Réserver un RDV] │
  └──────────────────────────────────────────────────────┘
  ```
  Succès : « Demande enregistrée — nous vous contactons pour qualifier votre besoin. » (pas de date promise).
- **Rendez-vous** : `/studio-agence/rendez-vous` (Cal.com inline/Calendly + fallback lien), message clair « aucune connexion Google requise ».
- **Devis public** : `/devis?token=…` :
  ```
  Devis n° … · [entreprise] · valable jusqu'au …
  Description / périmètre / délai / inclus / remboursement
  Montant : … · Acompte : X % (… ) · Solde : …
  [ Payer l'acompte ] ou [ Payer le devis ]  (YouCan/SasPay selon pays)
  ```
- Pages légales : `/confidentialite` (déjà statique, à compléter), `/cgv`/conditions d'utilisation, mentions légales.

### 3.2 Admin `/admin` (extension de l'existant)
```
┌ Sidebar ───────┬──────────────────────────────────────────────┐
│ Vue d'ensemble │ [Onglet] Demandes · Intérêt · RDV · Devis ·   │
│ Demandes  (3)  │ Encaissements · Leads · Catalogue · Réglages  │
│ Intérêt        │ ┌ Filtres : option ▾ budget ▾ statut ▾ date ▾ │
│ RDV            │ │ Recherche …            [Exporter CSV]       │
│ Devis          │ ├ Tableau (temps réel, nouvelle ligne en vert)│
│ Encaissements  │ │ Date | Email | Entreprise | Option | Budget │
│ Leads          │ │ Statut ▾ (inline) | Actions (RDV, devis)    │
│ Catalogue      │ └─────────────────────────────────────────────┘
│ Réglages       │ Répartition des budgets par option (barres)   │
│                │ Progress → seuil 10 : ████████░░ 8/10        │
└────────────────┴──────────────────────────────────────────────┘
```
- **Demandes** : filtres option/budget/statut/date, recherche, CSV, changement de statut, Realtime.
- **Intérêt par option** : nombre de demandes, répartition budgets, barre seuil configurable (défaut 10), bouton « seuil atteint → lancer vérification Google » (manuel, pas de promesse).
- **RDV** : liste planifié/effectué/annulé, lien fiche lead.
- **Devis** : liste + builder (lead, description, montant, devise, zone/passerelle auto, options, acompte %, validité, conditions, prévisualisation, envoyer) ; statuts, relances, lien.
- **Encaissements / Entonnoir** : `waitlist → RDV planifié → devis envoyé → payé`, montants par devise ; acompte/solde.
- **Fiche lead** : coordonnées, demandes, RDV, devis, paiements, historique (audit).
- **Catalogue** : CRUD `catalog_items` (agent, niveau, nom, description, base, supplément, devise, statut, ordre, actif).
- **Réglages** : seuil, lien agenda, conditions par défaut du devis, chat Telegram (test), devise par défaut.

### 3.3 Espace client `/app` (Phase 1, mobile d'abord)
```
[/app] Connexion : [Lien magique]  [Continuer avec Google]   (scopes openid email profile uniquement)
  └ Après 1re connexion → Onboarding 3 questions :
     1) Quels outils utilisez-vous ? (cases)  2) Où sont vos documents ?  3) Comment contactez-vous vos clients ?
     → enregistre clients.profile → Accueil personnalisé
┌ Accueil ────────────────────────────────────────────────┐
│ Bonjour [entreprise] · abonnement : actif / essai / …   │
│ Prochaine échéance : …                                  │
│ ┌ Chatbot site ─┐ ┌ Prospection ─┐ ┌ Cerveau ────────┐  │
│ │ ● actif       │ │ ● actif      │ │ ● en config.    │  │
│ │ 1 240/1 500 msg│ │ 6/20 recherches│ │ 12 docs indexés│  │
│ │ [Configurer]  │ │ [Voir]       │ │ [Inviter]       │  │
│ └───────────────┘ └──────────────┘ └─────────────────┘  │
│ Alertes : quota à 80 %, clé invalide, impayé à venir    │
├ Mes agents ──────────────────────────────────────────────┤
│ Chatbot : [Copier le widget] · couleurs/nom · message    │
│   d'accueil · n° transfert WhatsApp · base (FAQ/produits)│
│ Prospection : secteurs/villes · quota Places restant ·   │
│   modèles de messages · prospects · réponses · STOP      │
│ Cerveau : collections · droits · code Telegram 1 usage   │
│   · chats liés ([Déconnecter])                            │
├ Sources ─────────────────────────────────────────────────┤
│ [Déposer PDF/DOCX/XLSX/TXT] [Lien site] [Drive]          │
│   statut : en cours / indexé / échec · [Re-synchroniser]  │
│   Drive : e-mail du compte de service + guide pas à pas  │
├ Équipe ──────────────────────────────────────────────────┤
│ Membres (owner/admin/membre) · [Inviter par e-mail]      │
│ changer rôle · retirer · accès par collection            │
├ Facturation ─────────────────────────────────────────────┤
│ Statut du mois · [Régler maintenant] (YouCan/SasPay)     │
│ Historique + reçus PDF · devis reçus + lien de paiement  │
│ Options : [M'inscrire en liste d'attente]                │
├ Aide ────────────────────────────────────────────────────┤
│ [Réserver un rendez-vous] · message au support (ticket)  │
│ FAQ · guides                                               │
└ Paramètres ──────────────────────────────────────────────┘
  entreprise · langue (FR/EN/AR) · guide SPF/DKIM · export · suppression (09-08)
```
- Navigation mobile : barre basse `Accueil · Agents · Sources · Équipe · Plus` (Facturation/Aide/Paramètres).
- Rôles : `owner` (tout + facturation + suppression) ; `admin` (config/équipe) ; `membre` (usage, tickets, sources selon droits).
- **Phase 2** (après validation) : Activité (conversations/leads/commandes CSV + questions sans réponse), BYOK, Notion/M365, notifications client, multilingue complet.

## 4. Sécurité & tests

- Aucune clé dans le code ; secrets : Supabase Edge secrets, `.env` serveur, jamais côté navigateur. Clés BYOK chiffrées (Phase 2) ou stockées côté serveur uniquement.
- Logs : ids/statuts uniquement ; **jamais** le contenu des documents, messages, tokens, clés.
- `audit_log` : actions sensibles (changement de rôle, suppression, clé API, envoi devis, changement catalogue) ; append-only (insert service_role, aucun update/delete).
- Tests RLS obligatoires :
  1. `catalog_items` : lecture anon des actifs OK.
  2. `waitlist_options` : insert anon avec consentement OK, sans consentement refusé ; select anon = 0 ligne ; admin lit.
  3. `leads/appointments/quotes/quote_payments` : anon 0 ; admin OK.
  4. `/app` : client A ne voit jamais client B (members, tickets, usage, sources, agent_configs, knowledge) ; membre non autorisé ne modifie pas ; owner/admin OK ; dernier owner protégé.
  5. Webhooks : signature invalide → 401 ; rejeu → idempotent ; montant/devise incohérents → 400 ; devis payé une seule fois.
  6. Anti-spam waitlist : honeypot, > N requêtes/IP/10 min, doublon email+option.
  7. Devis public : token inconnu/expiré → 404/410 ; pas de fuite de données internes.
- RLS + Realtime : activer Realtime uniquement sur les tables admin nécessaires (`waitlist_options`, `appointments`, `quotes`) avec policies admin ; pas de diffusion anon.

## 5. Découpage proposé (validation après chaque étape)

| Étape | Contenu | Livrable |
|---|---|---|
| **0. Plan + schéma** (ce document) | Écrans + schéma + questions | validation |
| 1. Schéma & RLS | migrations `catalog_items`, `waitlist_options`, `leads`, `appointments`, `quotes`, `quote_payments`, `invoices`, `admin_settings`, `telegram_outbox`, `members`, `client_profiles`, `agent_configs`, `knowledge_collections`, `collection_access`, `client_sources`, `telegram_invites`, `prospect_replies`, `unsubscribes`, `tickets`, `usage_counters`, `audit_log`, `data_exports`, `deletion_requests` + helpers + tests | migrations + tests RLS |
| 2. Catalogue + liste d'attente | Edge `waitlist-submit`, formulaire + modale, total dynamique, honeypot/rate-limit | site + Edge |
| 3. Alertes Telegram | `notify-admin`, `telegram_outbox`, DB webhooks/n8n, résumé 18h, chat id | alertes testées |
| 4. Admin | onglets Demandes/Intérêt/RDV/Devis/Encaissements/Leads/Catalogue/Réglages + Realtime + CSV | `/admin` étendu |
| 5. Site pro | hiérarchie, sections, FAQ, SEO, mobile | `/studio-agence` |
| 6. RDV + devis + paiement unique | Cal webhook, devis, acompte/solde, webhooks, reçu PDF, relances, funnel | parcours testé |
| 7. `/app` Phase 1 | 7a auth/onboarding/accueil/équipe ; 7b agents/sources ; 7c facturation/aide/paramètres | app + tests isolation |
| 8. Phase 2 `/app` | activité, BYOK, connecteurs, notifications, multilingue | après validation |

## 6. Points à valider avant de coder

1. **Budgets** : `<500 / 500-1500 / 1500-3000 / >3000 MAD` — OK ?
2. **Prix** : je n'invente rien. Donne-moi les **prix de base par agent** et les **suppléments Connecté**, ou choisis : (a) je crée le catalogue avec prix `NULL` = « Sur devis » et tu les saisis dans `/admin` avant publication ; (b) tu me donnes la grille maintenant. Les options « Sur mesure » restent sans prix, en liste d'attente.
3. **Clients** : réutiliser `agence_tenants` comme table `clients` (`client_id = agence_tenants.id`) — OK ? Et créer `leads` unifiée (waitlist/démo/contact) — OK ?
4. **Catalogue** : valider la matrice par agent :
   - Chatbot site : Essentiel (widget + espace/Telegram + e-mails Resend + agenda par lien) ; Connecté (Drive/Agenda compte de service, Notion, Microsoft 365) ; Sur mesure (Gmail lecture, Drive complet, agenda bidirectionnel).
   - Prospection B2B : idem + options liées aux données (Places, e-mails, agenda).
   - Cerveau d'entreprise : idem + collections/droits.
   - Les options « Connecté » sont-elles disponibles pour **les 3 agents** ou seulement certains ?
5. **Devis** : garder 4 statuts (`brouillon|envoyé|payé|expiré`) + suivi acompte/solde dans `quote_payments`, ou ajouter `acompte_payé` ? Conditions par défaut (périmètre/délai/inclus/remboursement) à rédiger ensemble ; validité par défaut (7/14/30 jours) ?
6. **Agenda** : Cal.com ou Calendly ? Lien/event type + secret de webhook. **Telegram** : fournis `ADMIN_TELEGRAM_CHAT_ID` (ou envoie `/start` au bot depuis ton compte pour que je le récupère).
7. **Google login** : utiliser le fournisseur Google de Supabase Auth (scopes `openid email profile` uniquement, pas d'offline) — même client OAuth ou nouveau ? L'ancien `/google/oauth` (Gmail/Drive) reste séparé pour les intégrations.
8. **`/app`** : remplace `/studio-agence/espace?key=…` (redirection) ou coexiste ? (Je recommande `/app` = espace complet, et `/studio-agence/espace` = raccourci snippet/Telegram conservé.)
9. **Périmètre Phase 1 `/app`** : je propose de livrer 7a (auth/onboarding/accueil/équipe) d'abord, puis 7b (agents/sources), puis 7c (facturation/aide/paramètres), avec validation entre chaque.
10. **WhatsApp/Meta** : hors périmètre (Phase 2 / après validation Meta), comme demandé.


---

## 7. Tarifs Google vérifiés (17/12/2026) & grille retenue — HYPOTHÈSES

### 7.1 Ce que Google facture réellement (vérifié)
- **Google Workspace (Maroc, via revendeur local)** : Business Starter **649 DH/utilisateur/an** (~54 DH/mois), Business Standard **1 349 DH/utilisateur/an** (~112 DH/mois), facturation annuelle en MAD — [Clouder Maroc](https://www.clouder.ma/en/google-workspace). C'est l'abonnement nécessaire pour un Drive/Agenda professionnel partagé avec un compte de service.
- **Google Places API (New)** : un **compte de facturation Google Cloud est obligatoire** — [Google Maps Platform](https://developers.google.com/maps/documentation/places/web-service/get-api-key). Chaque SKU a un **quota mensuel gratuit** : 10 000 événements « Essentials », 5 000 « Pro », 1 000 « Enterprise » ; au-delà, tarifs par 1 000 (Text Search Pro ~32 $, Enterprise ~40 $ selon palier) — [usage & billing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing), [pricing](https://developers.google.com/maps/billing-and-pricing/pricing). Pour notre volume (8 recherches × 3 passages/jour ≈ 720/mois), on reste **dans le quota gratuit** Enterprise (1 000) ou Pro (5 000) : coût Places ≈ **0 MAD** tant qu'on ne dépasse pas, puis ~320–400 MAD par 1 000 recherches supplémentaires.
- **Google OAuth / vérification** : la vérification Google est gratuite, mais les **scopes restreints** (Gmail lecture, Drive complet, agenda bidirectionnelle) exigent une **évaluation CASA annuelle par un tiers agréé**, de l'ordre de **5 000 à 75 000 $+/an** selon le périmètre — [guide de vérification OAuth](https://github.com/legioncodeinc/vibe-coding-tools/blob/c1e05d022d865e32f4cb93d313d5f51ad0175a0b/plugins/platform-and-release-tools/skills/auth-stinger/guides/07-google-oauth-verification.md). Uniquement pour le niveau **Sur mesure** ; c'est la raison de la liste d'attente.
- **Gemini 3.5 Flash (Vertex / Model Garden)** : tarification à l'usage ; ordre de grandeur public ~2,70 $/1M tokens en entrée et ~16,20 $/1M en sortie (selon SKU/cache) — [Google Cloud Model Garden](https://cloud.google.com/model-garden/pricing). Hypothèse de calcul : 1 500 messages/mois ≈ 2–3 M tokens entrée + 0,5 M sortie → **~30 à 140 MAD/mois/client** (DeepSeek/Gemini, avec cache).
- **Notion Plus** : ~10 $/membre/mois annuel (~12 $ mensuel) — [Plaky](https://plaky.com/learn/plaky/notion-pricing/). **Microsoft 365 Business Basic** : ~6,00 $/membre/mois annuel (~7,20 $ mensuel) — [LeanOps](https://leanopstech.com/blog/annual-vs-monthly-saas-billing/).
- **Resend** : hypothèse 0–20 $/mois (quota gratuit puis offre Pro) ; **infra/support** : hypothèse 200–400 MAD/mois/client.

### 7.2 Grille retenue (MAD/mois, hors taxes, éditable admin)

| Agent | Essentiel (base) | Connecté — Drive/Agenda compte de service | Connecté — Notion | Connecté — Microsoft 365 | Total avec toutes les options Connecté | Sur mesure (liste d'attente, à partir de) |
|---|---|---|---|---|---|---|
| **Chatbot site web** | **1 500** | +600 | +300 | +500 | **2 900** | **3 500** (sur devis) |
| **Prospection B2B** | **2 500** | +600 | +300 | +500 | **3 900** | **3 500** (sur devis) |
| **Cerveau d'entreprise** | **1 900** | +600 | +300 | +500 | **3 300** | **3 500** (sur devis) |

- **Fourchette 1 500 → 3 900 MAD/mois** (et « plus de 3 000 » atteint avec les options Connecté et le Sur mesure) — conforme à la demande « entre 1 500 et plus de 3 000 ».
- **Légitimité des suppléments Google/Notion/M365** : ils couvrent l'abonnement (Workspace 54–112 DH, Notion 100–120 DH, M365 60–72 DH), la configuration, la gestion des droits et la marge ; le prix de base reste dans la fourchette demandée.
- **Sur mesure ≥ 3 500 MAD** : uniquement en liste d'attente ; le seuil de 10 demandes qualifiées déclenche la décision de lancer la vérification Google (CASA). À 3 500 MAD, viable si CASA bas (~5 000 $/an) et ≥ 10 clients ; sinon devis plus élevé (5 000–6 500 MAD) ou report. Aucune date promise.
- **Hypothèses** : prix en MAD, hors taxes ; les devis peuvent être émis en EUR/USD/FCFA/XAF selon la zone ; prix éditables dans `/admin` ; le catalogue initial est un point de départ, pas un engagement.
- **Coût/marge estimés** : Chatbot ~250–500 MAD/mois de coûts directs → marge ~65–80 % ; Prospection ~500–900 → ~65–75 % ; Cerveau ~300–650 → ~65 % ; Connecté : coûts 60–120 + ops, marge >60 % ; Sur mesure : CASA amorti + Workspace + IA/infra ≈ 850–1 700 MAD → marge 50–60 % à 3 500 si lancement à 10+ clients et CASA bas.

## 8. Étape 1 — RÉSULTAT (appliquée le 17/12/2026)

- Migration **`20260101003700_catalogue_app_schema.sql`** appliquée et enregistrée (`catalogue_app_schema`).
- **23 nouvelles tables**, **23/23 avec RLS activée** : `catalog_items`, `leads`, `waitlist_options`, `admin_settings`, `appointments`, `quotes`, `quote_payments`, `invoices`, `members`, `client_profiles`, `agent_configs`, `knowledge_collections`, `collection_access`, `client_sources`, `telegram_invites`, `prospect_replies`, `unsubscribes`, `tickets`, `usage_counters`, `audit_log`, `data_exports`, `deletion_requests`, `telegram_outbox`.
- Helpers : `est_admin_plateforme()`, `est_membre(client_id)`, `est_admin_client(client_id)` ; trigger `waitlist_creer_lead` ; trigger `members_proteger_owner` ; colonne `agence_knowledge.collection_id`.
- **Catalogue initial : 15 lignes** (3 bases + 9 options Connecté + 3 Sur mesure) + `admin_settings` (seuil 10, validité 14 j, budgets).
- **Tests réels** :
  - Catalogue anon : 200, 15 lignes ; base 1 500 / 2 500 / 1 900 ; Sur mesure 3 500.
  - `waitlist_options` : insertion anon **201**, lecture anon **[]** (200), lecture admin/service **OK**, lead auto-créé, consentement=false → **401**, doublon email/option → **409**.
  - `leads` / `quotes` anon : **[]**.
  - **Isolation A/B** : A (owner studio-agence) ne voit que ses tickets/usage/membres ; B (membre demo-app-review) ne voit que les siens ; B ne peut pas modifier `agent_configs` (0 ligne) ; A (owner) peut ; A ne peut pas modifier le ticket de B ; l'admin plateforme voit les deux clients + la waitlist.
  - **Dernier owner** : tentative de rétrogradation → **400 « Impossible de retirer le dernier propriétaire du client. »**
  - Nettoyage : 0 compte `qa-rls-*`, 0 waitlist, 0 membre, 0 ticket, 0 devis, 0 RDV ; catalogue 15 conservé.
- **Prochaine étape (en attente de ta validation)** : étape 2 — Edge `waitlist-submit` (honeypot + rate-limit IP + doublon), formulaire/modale publique, total dynamique base + options, puis validation avant étape 3 (Telegram).


## 9. Étape 2 + BYOK — RÉSULTAT (17/12/2026)

### 9.1 BYOK — option et prix (proposition validée)
- Le client qui utilise **ses propres clés API** bénéficie de prix réduits, activés par le switch « J'utilise mes propres clés API (BYOK) — prix réduits » sur le catalogue.
- **Prix BYOK (MAD/mois)** : Chatbot **1 200** (au lieu de 1 500) ; Prospection **2 000** (au lieu de 2 500) ; Cerveau **1 500** (au lieu de 1 900).
- **Options Connecté en BYOK** : Drive/Agenda +200 (au lieu de +600), Notion +150 (au lieu de +300), Microsoft 365 +150 (au lieu de +500) — l'abonnement et la configuration restent à la charge/gestion du client.
- **Sur mesure** : 3 500 MAD (inchangé ; vérification Google/CASA à la charge de la plateforme), liste d'attente, sur devis.
- Fourchette standard : 1 500 → 3 900 MAD ; BYOK : 1 200 → 2 500 MAD ; Sur mesure : à partir de 3 500 MAD.
- Prix stockés dans `catalog_items.prix_base_byok` / `prix_mensuel_byok` — modifiables admin, jamais codés en dur côté site. Le site charge le catalogue depuis Supabase et recalcule le total (base + options cochées, conservées lors du passage BYOK).

### 9.2 Intégration automatique des clés (sans intervention de l'admin)
- **Page client `/app`** (début de l'espace client, mobile-first) : connexion par **lien magique e-mail** (Supabase Auth / Resend ; aucun scope Google sensible), auto-création du rôle `owner` si l'e-mail correspond à un client sans membres, puis gestion BYOK.
- **Fournisseurs** : DeepSeek, Gemini, OpenRouter, Resend, Google Places (API key), Google compte de service (JSON).
- **Sécurité** : clés chiffrées **AES-256-GCM** (secret Edge `BYOK_ENC_KEY`), jamais renvoyées au navigateur, jamais dans les logs ; l'UI n'affiche que label, indice (4 derniers caractères / e-mail du compte de service), statut, dernière erreur ; `client_api_keys` RLS activée sans policy client (accès service_role uniquement) ; chaque action (`byok_save`, `byok_test`, `byok_delete`) est tracée dans `audit_log` (sans clé).
- **Test automatique** : à l'enregistrement, la clé est testée chez le fournisseur ; refusée si invalide (400) ; statut `valide`/`invalide` ; bouton Tester / Supprimer.
- **Utilisation automatique par les agents** :
  - Chatbot (`agence-chat`) : DeepSeek/Gemini du client en priorité, sinon plateforme ; `agence_usage.metadata.byok = true` vérifié.
  - Prospection (`agence-prospection`) : Places (clé client ou compte de service), DeepSeek, Resend du client ; sinon plateforme.
  - Cerveau d'entreprise / Telegram : le relais lit et déchiffre les clés BYOK du tenant lié et les passe à `answerAI`.
- **Tests réels** : clé DeepSeek valide → test OK, chiffrée, `byok: true` dans l'usage du chat ; clé invalide → 400 ; suppression → retour plateforme ; audit tracé ; 0 compte QA restant.

### 9.3 Liste d'attente + catalogue (étape 2)
- Edge **`waitlist-submit`** : honeypot, rate-limit **5 demandes / 10 min / IP** (IP hachée SHA-256, jamais en clair), doublon e-mail+option, consentement obligatoire, budget obligatoire, option `liste_attente` uniquement ; crée le lead via trigger ; aucune date promise. Tests : valide 200, doublon 200 `duplicate`, honeypot 200 sans insertion, consentement false 400, budget invalide 400, option Connecté refusée 400, 6e/7e requête → **429**.
- **Site** : section « Niveaux & options » avec 3 cartes agents (Chatbot, Prospection, Cerveau), base Essentiel, options Connecté cochables, total dynamique, switch BYOK, bouton **« Rejoindre la liste d'attente Sur mesure »** → modale (nom, entreprise, e-mail, téléphone, budget `<500 / 500-1500 / 1500-3000 / >3000 MAD`, message, consentement + lien confidentialité). Les 3 agents Phase 1 sont affichés ; Meta reste hors cartes agents (liste d'attente VIP). Les abonnements Starter/Business/Scale et leur paiement existant restent intacts.
- **UI testée en ligne** : 3 cartes agents, 3 cartes catalogue, bases 1 500 / 2 500 / 1 900 ; option +600 → total 2 100 ; BYOK → base 1 200 et total 1 400 avec l'option cochée conservée ; modale → demande enregistrée ; 0 erreur console ; 0 débordement 1360.
- Base finale : catalogue 15, waitlist 0, leads 0, clés 0, membres 0, audit 0, comptes QA 0.

### 9.4 Prochaine étape (en attente de validation)
- Étape 3 : alertes Telegram (nouvelle demande instantanée + résumé quotidien 18h Maroc + outbox/retry) ; besoin de **`ADMIN_TELEGRAM_CHAT_ID`** (ou envoyer `/start` au bot `@StudiaAgentIAMaroc_bot` pour que je le récupère).


## 10. Étape 3 (alertes Telegram) + BYOK universel — RÉSULTAT (17/12/2026)

### 10.1 BYOK universel — n'importe quelle clé IA, ajout self-service
- **Tous fournisseurs IA** : en plus de DeepSeek/Gemini/OpenRouter, le client ajoute dans `/app` **n'importe quel modèle** via :
  - **OpenAI-compatible** : OpenAI, Groq, NVIDIA NIM, Qwen/Alibaba (compatible), Mistral, Together, OpenRouter, Ollama/LM Studio, etc. (URL de base + modèle + clé) ;
  - **Anthropic** (Claude) : URL de base + modèle + clé.
- **Plusieurs modèles par client**, un **modèle par défaut** ; l'agent l'utilise automatiquement en priorité. Test automatique à l'enregistrement et bouton Tester ; refus si le fournisseur rejette ; statut valide/invalide.
- **Sécurité** : chiffrement AES-256-GCM (`client_ai_endpoints.cle_chiffree`), clé jamais renvoyée ni loggée ; table RLS sans policy client (service_role/Edge uniquement) ; **anti-SSRF** : HTTPS public obligatoire, localhost/IP privées/`.local`/`.internal` refusés ; audit `byok_endpoint_save/test/delete/default` ; secrets `BYOK_ENC_KEY` côté Edge.
- **Utilisation automatique** : Chatbot (`agence-chat`) → endpoint personnalisé prioritaire (testé : `moteur = custom:OpenRouter éco`, `usage.byok = true`) ; Prospection (`agence-prospection`) → génération d'e-mail via l'endpoint ; Telegram/Cerveau → relais lit et déchiffre les endpoints du tenant lié. Repli sur DeepSeek/Gemini de la plateforme en cas d'échec.
- **Tarifs BYOK inchangés** : Chatbot 1 200 / Prospection 2 000 / Cerveau 1 500 MAD ; options +200/+150/+150 ; Sur mesure 3 500 (liste d'attente). Un modèle personnalisé compte comme BYOK (switch sur le catalogue / mention au devis).
- **Tests** : ajout OpenRouter (`openai/gpt-oss-20b`) via UI `/app` → testé, défaut, 1 endpoint ; chat → `custom:OpenRouter éco`, `byok: true` ; SSRF `http://localhost:5432` → 400 ; clé invalide → 400 ; suppression → OK ; audit ; nettoyage. `/app` : formulaire + 6 fournisseurs + endpoints, 0 erreur console.
- **Coûts OpenRouter** : modèles NVIDIA/Qwen gratuits testés ont renvoyé une réponse vide ; Gemini a répondu trop court ; `openai/gpt-oss-20b` (économique) a été retenu pour la revue et le test d'endpoint.

### 10.2 Alertes Telegram (étape 3) — avec les clés du `.env`
- **Configuration** : bot admin **@mon_agent_don_bot** (`TOKEN_BOT_TELEGRAM_ADMIN`) et chat admin `ID_BOT_TELEGRAM` = `8217773178` ; secrets Edge `ADMIN_TELEGRAM_BOT_TOKEN` / `ADMIN_TELEGRAM_CHAT_ID` ; ajoutés au `.env` serveur. Le token n'est jamais affiché/committé.
- **Alerte instantanée** : trigger `waitlist_vers_outbox` → `telegram_outbox` (dédupliqué) ; `waitlist-submit` appelle `notify-admin` immédiatement ; timer `agence-telegram.timer` toutes les 5 min en secours/retry (backoff 1 min → 2 h, max 5 essais → `failed`) ; alerte ticket support via trigger `ticket_vers_outbox`.
- **Message** : option, entreprise, nom, budget, e-mail, BYOK oui/non, heure Maroc, lien admin.
- **Résumé quotidien 18h Maroc** : Edge `admin-daily-summary` (vérifie l'heure Maroc, idempotent via `admin_settings.daily_summary_last_date`), nouvelles demandes du jour, total par option, seuil d'intérêt (10) : `x/10`, seuil atteint / proche ; envoi direct + outbox de secours ; timer toutes les 5 min.
- **Tests réels** : test Telegram admin OK (message reçu) ; demande `qa-tg2` → outbox `waitlist_new` **sent** dès l'appel (attempts 1, 0 pending), lead créé ; `notify-admin` sans clé → **401** ; idempotent → 0 traité ; `admin-daily-summary force` → **sent: true** (message reçu) ; hors 18h → `skipped` ; date non marquée en mode force ; base nettoyée (0 waitlist/leads/outbox/audit/QA).
- **Fichiers** : `_shared/telegram.ts`, `notify-admin`, `admin-daily-summary`, trigger outbox, `client_ai_endpoints`, `/opt/e-booklive/telegram-cron.sh`, `agence-telegram.timer` (toutes les 5 min).

### 10.3 Prochaine étape (en attente de validation)
- **Étape 4 — Admin `/admin`** : vue **Demandes** (liste + filtres + fiche lead), **Intérêt par option** (compteurs, seuil configurable 10, déclenchement), **Realtime**, **export CSV**, actions statut (nouveau/contacté/converti), et accès aux alertes Telegram / test. Puis étape 5 (refonte site), étape 6 (RDV → devis → paiement unique), étape 7 (`/app` Phase 1 complète).


## 11. Étape 4 — Admin Demandes / Intérêt / Realtime / CSV — RÉSULTAT (17/12/2026)

- **Accès** : `/admin` → lien sidebar **« Demandes & intérêt »**, ou directement **`/admin/demandes`** (noindex, session admin partagée avec `/admin`, lien magique + mot de passe ; redirection Auth ajoutée).
- **Fichiers** : `web/admin-demandes.html`, Edge `admin-demandes`, migration `20260101004000` (notes, seuil, trigger alerte seuil, Realtime), `notify-admin` (format `seuil_atteint`), `web/vendor/supabase-js.min.js` (auto-hébergé pour respecter la CSP).
- **Écran** :
  - KPI : demandes, aujourd'hui (18h Maroc), nouvelles, contactées, converties, BYOK ;
  - **Intérêt par option** (3 options Sur mesure, compteurs + barre de progression) + **seuil éditable** (défaut 10, 1–1000) ; états En cours / Proche (≥80 %) / Seuil atteint ; alerte Telegram **une seule fois par option** quand le seuil est atteint (trigger `waitlist_seuil_alerte` + dédup `seuil:<option>`) ;
  - **Dernières demandes** (5) + **toutes les demandes** : recherche (nom, entreprise, e-mail, téléphone), filtres option / statut / budget / BYOK, réinitialisation ; 100 dernières affichées + total ; export **CSV** complet filtré (séparateur `;`, UTF-8 BOM, 16 colonnes : date Maroc, option, agent, contact, budget, BYOK, statut, source, message, notes, lead, etc.) ;
  - **Fiche lead** (modale) : coordonnées, entreprise, budget, option, BYOK, message, lead lié, source ; **notes internes** enregistrées ; boutons **Nouveau / Contacté / Converti (suite RDV/devis)** ; synchro `leads` (statut + notes) ; liens mailto/tel/WhatsApp ;
  - **Realtime** : abonnement `waitlist_options` + `leads` via supabase-js local (CSP-safe) ; indicateur « Temps réel actif » ; rafraîchissement auto 30 s en secours ; **testé : 4 → 5 demandes sans rechargement** ;
  - Responsive : mobile 390 px sans débordement de page (tableau défilable dans son conteneur).
- **API `admin-demandes`** (JWT admin obligatoire) : `list`, `stats`, `get`, `update`, `set_seuil`, `export`. Sécurité : 401 sans session, 403 pour un non-admin, RLS admin ; audit `admin_demande_update`, `admin_seuil_update`, `admin_export_csv`.
- **Tests réels** : 401/403 ; stats (total/today/BYOK/par budget) ; filtres q / BYOK / statut ; fiche ; update contacté → lead `contacte` + notes synchronisées ; converti → lead `rdv_planifie` ; CSV BOM + lignes ; seuil 3 (2/3 en cours) puis 2 → `seuil_atteint` outbox + `notify-admin` 4 alertes envoyées ; seuil restauré 10 ; UI fiche/notes/statut/CSV/filtre/Realtime/mobile OK, 0 erreur console ; base nettoyée (0 waitlist/leads/outbox/audit/QA, seuil 10, 1 membre admin existant).
- **Prochaine étape (en attente de validation)** : **étape 5 — refonte pro du site** (hiérarchie : hero « Demander une démo », 3 agents, niveaux/prix, options, liste d'attente, BYOK, réalisations, FAQ, contact ; harmonisation avec le catalogue et la liste d'attente ; sans casser les paiements Starter/Business/Scale existants). Puis étape 6 (RDV → devis → paiement unique) et étape 7 (`/app` Phase 1 complète).


## 12. Étape 5 — Refonte du site + audit complet — RÉSULTAT (17/12/2026)

### 12.1 Refonte de `/studio-agence`
- **Hiérarchie** : hero (promesse « 3 agents IA », CTA principal **Demander une démo**, secondaire **Voir les niveaux et les prix**, tertiaire Tester Awa) → 3 agents → **Niveaux & options** (catalogue DB, total dynamique, switch BYOK) → **BYOK** (section dédiée : vos clés, modèles, test auto, chiffrement, `/app`) → **Forfaits agents** existants (Starter/Business/Scale, paiement inchangé) → Fonctionnement → Sous le capot → Démo Awa → **Demander une démo** → Pourquoi → **Réalisations** → Instagram/WhatsApp (liste d'attente VIP, sans date) → **FAQ (13 questions)** → CTA final → **Contact**.
- **Navigation** : Agents, Niveaux, BYOK, Démo, Réalisations, Forfaits, FAQ, Contact + CTA Demander une démo ; tous les ancrages vérifiés (0 lien mort).
- **BYOK** : section dédiée avec 12 fournisseurs/modèles (OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, NVIDIA, Qwen, Groq, Mistral, Resend, Places, compte de service), parcours en 3 étapes, lien `/app`, rappel que les prix BYOK sont dans le catalogue (aucun prix nouveau codé en dur).
- **Contenus corrigés** : suppression de « 5 agents », « sous 7 jours », « déjà inclus », « 10 premiers déploiements », « réponse en 2 s », « 5 agents / 3 packs » ; Meta = **liste d'attente VIP, validation en cours, aucune date promise** ; Sur mesure = **liste d'attente, sur devis, sans date** ; FAQ mise à jour (niveaux, BYOK, Sur mesure, différence avec Starter/Business/Scale, frais, Meta, données) ; politique de confidentialité complétée (2.6 liste d'attente, 2.7 clés BYOK chiffrées, 2.8 alertes Telegram, conservation, sous-traitants BYOK/Cal.com).
- **Conservé** : forfaits Starter 390 / Business 890 / Scale 1 790 (mensuel/annuel −20 %, MAD/FCFA/EUR/USD), boutons « Choisir », paiement SasPay/YouCan Pay et tunnel existants intacts. Testé : 3 cartes, 390/890/1790, annuel 312, EUR 31,20 ; Awa réponde avec les nouveaux niveaux/BYOK/Sur mesure.

### 12.2 Audit des fonctionnalités ajoutées (et corrections)
| Domaine | Vérification | Résultat |
|---|---|---|
| Migrations | 037 → 041 enregistrées ; 25 tables, RLS activée partout | ✅ |
| Catalogue | 15 lignes ; bases 1 500/2 500/1 900 ; BYOK 1 200/2 000/1 500 ; options ; Sur mesure 3 500 | ✅ |
| RLS | anon : catalogue 15, waitlist/leads/clés/endpoints = [] ; insert direct waitlist = **401** ; Edge waitlist = **200** + lead + outbox **sent** | ✅ |
| Sécurité waitlist | **migration 041** : suppression de l'insertion directe anon ; passage obligé par `waitlist-submit` (honeypot + rate-limit 5/10 min + doublon) | ✅ corrigé |
| Edge functions | 55 déployées ; `waitlist-submit`, `client-byok`, `notify-admin`, `admin-daily-summary`, `admin-demandes`, `agence-chat`, `agence-prospection`, `agence-checkout`, webhooks, etc. présentes | ✅ |
| Secrets | 60 secrets ; `BYOK_ENC_KEY`, `ADMIN_TELEGRAM_*`, `RESEARCH_API_KEY`, IA/Resend/Google, SasPay/YouCan présents (noms vérifiés, aucune valeur exposée) | ✅ |
| Auth | 12 redirect URLs dont `/admin`, `/admin/demandes`, `/app`, `/app/**`, `/studio-agence/**`, `/mon-espace` | ✅ |
| BYOK | `/app` + Edge 401 sans JWT ; clés/endpoints vides en base ; RLS sans lecture anon ; test endpoint OpenRouter, SSRF, clé invalide, chat `custom:*` + `byok:true` (tests précédents) | ✅ |
| Admin | `/admin` + lien Demandes ; `/admin/demandes` 200 noindex ; Edge 401 sans session ; tests list/stats/update/CSV/seuil/Realtime | ✅ |
| Telegram | bot admin + chat configurés ; `notify-admin` 200 (0 en attente), `admin-daily-summary` skip hors 18h ; timer `agence-telegram.timer` **actif** (5 min) ; outbox 0 | ✅ |
| Paiements existants | `pricing_plans` intact ; forfaits + boutons + annuel/devises rendus ; `agence-checkout`, webhooks déployés | ✅ |
| Routes / SEO | `/studio-agence`, `/admin`, `/admin/demandes`, `/app`, `/confidentialite` 200 ; `/studio-live` **301** ; noindex `/admin`, `/admin/demandes`, `/app`, `/studio-agence/espace` ; robots ; sitemap `studio-agence` lastmod **2026-12-17** ; **sitemap resoumis Search Console (204)**, 17 URLs, 0 erreur | ✅ |
| Awa | prompt et réponses de secours mis à jour (niveaux, BYOK, Sur mesure, Meta sans date) ; déployée ; test UI : répond Essentiel/Connecté/Sur mesure/BYOK, sans ancien « seuls les forfaits » | ✅ corrigé |
| Infra | `e-booklive` actif, `relay` actif, `agence-telegram.timer` actif, `agence-automation.timer` actif ; `telegram-cron.sh` exécutable | ✅ |
| Base | catalogue 15, waitlist 0, leads 0, clés 0, endpoints 0, outbox 0, audit 0, comptes QA 0, seuil 10 | ✅ |

### 12.3 Reste au programme (non oublié)
- **Étape 6** : RDV (Cal.com/Calendly) → devis → paiement unique → webhook signé idempotent → reçu PDF → relances J+3/J+7 → fiche lead (tables `appointments`, `quotes`, `quote_payments`, `invoices` déjà créées ; `lien_agenda` à renseigner).
- **Étape 7** : `/app` Phase 1 complète (accueil, agents, sources, équipe, facturation, aide, tickets, audit, export/suppression) — actuellement `/app` = lien magique + BYOK.
- Meta : liste d'attente VIP en place ; activation après validation/App Review, sans date promise.


## 13. Étape 6 — RDV → devis → paiement unique / acompte+solde → reçu PDF → relances — RÉSULTAT (17/12/2026)

### 13.1 Parcours livré
- **Rendez-vous Cal.com** : page publique **`/studio-agence/rendez-vous`** (lien Cal.com lu depuis `admin_settings.lien_agenda`, sinon repli « Demander une démo » + WhatsApp) ; webhook signé **`calcom-webhook`** (HMAC SHA-256, secret `CALCOM_WEBHOOK_SECRET`) → crée/retrouve le lead, crée l’`appointment` (source `calcom`, `external_event_id = cal:<uid>`), passe le lead en `rdv_planifie`, gère l’annulation, alerte Telegram (`appointment_new`). URL à déclarer dans Cal.com : `https://ynephuutnazdnjhsdlsy.supabase.co/functions/v1/calcom-webhook`.
- **Admin `/admin/devis`** (lien depuis `/admin` et `/admin/demandes`) : KPI funnel (RDV, devis, encaissé, en attente, payés, reçus), configuration (lien Cal.com, acompte par défaut, validité, conditions), liste des RDV, création de devis depuis un lead (prestation, montant, devise, acompte %, zone, validité), envoi (lien de paiement + e-mail + génération des échéances), renvoi, copie du lien, ouverture page client, téléchargement des reçus, **confirmation manuelle** (virement/espèces), annulation.
- **Devis** : numérotation séquentielle `DEV-YYYY-0001` ; `acompte_pourcentage` 0/100 = **paiement unique** ; 1–99 = **acompte + solde** ; lien public par **token UUID non devinable** ; page **`/devis-paiement.html`** (YouCan Pay embarqué `yp.js`, redirection SasPay, polling de confirmation, reçus téléchargeables).
- **Paiements** : nouvelles branches **isolées** dans `youcanpay-webhook` et `saspay-webhook` (détection par `quote_payments.id` pour YouCan = `order_id`, par `metadata.quote_payment_id`/session pour SasPay) ; les branches abonnements/kits existantes ne sont pas modifiées. Vérification montant/devise, **idempotence** (statut payé + contrainte `provider_ref` + rejeu), échecs → `failed`, solde payable seulement après l’acompte (`quote-public`), FCFA → XOF côté API SasPay.
- **Reçu PDF** : généré avec `pdf-lib` (A4, reçu de paiement, montant, type, devis, client, réf. transaction), stocké dans le bucket privé **`factures`**, URL signée temporaire ; action admin `regenerer_recu` ; correction d’un bug d’encodage (espace fine U+202F non supporté par WinAnsi) ; e-mail de reçu via Resend (`receipt_sent`).
- **Relances** : Edge **`devis-relances`** (cron key) : J+3, J+7 (idempotentes via `reminder_j3_sent`/`j7_sent`), expiration automatique après `validite` ; ajouté au script `telegram-cron.sh` (timer 5 min).
- **Cal.com / confidentialité** : politique complétée (§2.5 devis/reçus, §2.6 waitlist, §2.7 BYOK, §2.8 Telegram, Cal.com, conservation). Sitemap : 18 URLs (dont `/studio-agence/rendez-vous`), resoumis Search Console (204 ; 0 erreur, 0 avertissement).

### 13.2 Tests réels
- **Devis** : création `DEV-2026-0001` 2 000 MAD, acompte 40 % ; envoi → tokenisation YouCan OK, liens acompte 800 / solde 1 200, e-mail (test `delivered@resend.dev` OK).
- **Webhook YouCan signé** : acompte → `paid`, solde créé, reçu `REC-2026-0001`, lead `devis_envoye` ; **rejeu → `already: true`**, un seul reçu, une seule alerte ; solde → `paid`, devis `paye`, lead `paye`, reçu `REC-2026-0002`, `full: true`, 2 alertes Telegram `quote_paid` **sent**.
- **PDF** : `%PDF-…` téléchargé via URL signée (2 044–2 070 octets) ; e-mail de reçu : `receipt_sent: true`, `pdf: true` (après correction encodage).
- **Relances** : `dry_run` J+3 = 1 ; envoi J+3 → flag `reminder_j3_sent` ; J+7 → flag `j7` ; validité dépassée → devis `expire` ; e-mails via `delivered@resend.dev` OK.
- **Paiement manuel FCFA** : devis unique 25 000 FCFA, `confirmer_paiement` → devis `paye`, lead `paye`, reçu PDF ; FCFA→XOF SasPay corrigé.
- **Cal.com** : signature valide → lead créé + `rdv_planifie`, appointment `cal:qa-…`, alerte `appointment_new` **sent** ; annulation → `annule` ; signature invalide → **401** ; configuration du lien → page RDV affiche le bouton Cal.com ; lien remis vide ensuite.
- **Sécurité webhooks** : YouCan signature invalide → **401** ; SasPay signature invalide → **401** ; branches existantes inchangées (imports + détection devis uniquement).
- **UI** : `/admin/devis` : KPI, config, création devis 1 500 MAD, envoi → acompte/solde 750/750, page client 1 bouton (acompte), formulaire YouCan monté (`yp-root`), 0 erreur CSP (polices `fonts.youcan.shop` ajoutées) ; page payée : reçu téléchargeable ; mobile 390 px sans débordement ; `devis-paiement.html` noindex ; `/admin/devis` noindex ; `/studio-agence/rendez-vous` 200.
- **État final** : 0 devis, 0 paiement, 0 reçu, 0 RDV, 0 lead, 0 outbox, 0 audit, 0 compte QA, 0 clé, 0 fichier de test ; catalogue 15 ; réglages : `lien_agenda` vide, acompte 50 %, validité 14 j, seuil 10 ; séquences réinitialisées.
- **Services** : `e-booklive`, `relay`, `agence-telegram.timer`, `agence-automation.timer` actifs ; `telegram-cron.sh` appelle `devis-relances`.

### 13.3 Limites / points à finir
- **Lien Cal.com réel** : non fourni → `lien_agenda` vide ; à coller dans `/admin/devis` ; ajouter le webhook Cal.com (URL ci-dessus, secret `CALCOM_WEBHOOK_SECRET` déjà configuré) ; tests Cal réalisés avec des payloads signés simulés.
- **Paiement carte réel** : formulaire YouCan monté et webhook signé testé ; aucun paiement carte réel encaissé dans ce test (pas de carte). SasPay : branche webhook valide non testable localement (secret masqué) — signature invalide 401, paiement manuel FCFA testé ; validation au premier paiement réel.
- **Étape 7** : `/app` Phase 1 complète (accueil, agents, sources, équipe, facturation, aide, tickets, audit, export/suppression) — `/app` = lien magique + BYOK pour l’instant.
- Meta : liste d’attente VIP ; activation après validation/App Review, sans date.


### 13.4 Fallback RDV sans Cal.com (ajout 17/12/2026)
- Tant qu’aucun lien Cal.com n’est configuré, `/studio-agence/rendez-vous` affiche un **formulaire de demande de créneau** (nom, e-mail, entreprise, téléphone, date/heure souhaitée, message, consentement) → Edge **`rdv-request`** (honeypot, rate-limit 5/h/IP hachée) → crée le lead (`rdv_planifie`), l’`appointment` (source `manuel`, notes « Demande de créneau — à confirmer »), alerte Telegram `appointment_new` (libellé « Demande de créneau (à confirmer) ») et audit.
- Dès qu’un lien Cal.com est collé dans `/admin/devis`, le bouton Cal.com remplace le formulaire ; le webhook Cal.com reste la voie automatique.
- Testé : formulaire → « Demande envoyée · 922921E1 », rendez-vous + lead + outbox `sent`, 0 erreur console ; nettoyé.


## 14. Étape 7 — `/app` Phase 1 (espace client multi-tenant) — RÉSULTAT (17/12/2026)

### 14.1 Livré
- **`/app`** : espace client complet, même session magic link que le BYOK, onglets **Accueil, Agents, Sources, Équipe, Facturation, Aide, Paramètres, Clés API (BYOK)** (BYOK visible owner/admin), responsive mobile.
- **Onboarding 3 questions** : outils, documents, canaux + langue → `client_profiles` (`completed_at`), modifiable depuis Accueil / Paramètres.
- **Agents** : les 3 agents ; réglages `objectif`, `ton`, `instructions` → `agent_configs` ; **réellement appliqués** : `agence-chat` (chatbot), `agence-prospection` (e-mails), relais Telegram (cerveau) ; testé : instruction « Réponds toujours en commençant par [QA-CONFIG] » → réponse DeepSeek commence par `[QA-CONFIG]`. Lecture seule pour les membres.
- **Sources** : ajout de texte (ou fichier `.txt/.md/.csv` lu localement), import d’URL HTTPS (via `lireSite`), liste, suppression (nettoie connaissances + collection) ; limite 60 connaissances ; collection par source.
- **Équipe** : liste, invitation par e-mail (lien magique Resend), activation automatique à la première connexion avec le bon e-mail, rôles owner/admin/membre, protection du dernier propriétaire, retrait ; un utilisateur = un espace en Phase 1.
- **Facturation** : lecture de l’abonnement (`subscriptions`), plan, statut, échéance, montant/devise, passerelle, usage cumulé, compteurs BYOK, liens vers les forfaits/WhatsApp ; **paiement existant inchangé**.
- **Aide** : création et liste de tickets (priorité, statut), alerte Telegram `ticket_new`, liens FAQ/RDV/WhatsApp/confidentialité.
- **Paramètres** : profil (prénom), entreprise (nom, téléphone, ville, secteur, site web), refaire l’onboarding, **export JSON** (bucket privé `exports`, URL signée 1 h, `data_exports`), **demande de suppression** (owner, `deletion_requests`, alerte admin `deletion_request`), **journal d’audit** (owner/admin, 150 dernières actions).
- **BYOK** : onglet conservé (fournisseurs + modèles IA personnalisés, test/chiffrement/suppression) ; réservé owner/admin ; clés jamais exposées.
- **Multi-tenant strict** : l’Edge `app-api` résout toujours le client via le membre JWT (jamais un `client_id` client) ; toutes les requêtes filtrées ; rôles contrôlés côté serveur ; audit de chaque action.

### 14.2 Tests réels
- **Isolation A/B** : A et B auto-owners de leurs espaces ; B ne voit ni les sources, ni l’équipe, ni les tickets, ni l’audit de A ; `source_delete` d’un ID de A par B → **404** ; C (avant invitation) → **me 404** ; C invité → me **200**, rôle membre, puis **403** sur `team_invite`, `agent_config_save` ; B ne voit pas C dans son équipe.
- **Onboarding** : enregistré (UI + API) ; agents : configuration enregistrée puis **appliquée au chat** ; sources texte + URL ; suppression ; tickets (outbox `ticket_new`) ; dernier owner : rétrogradation/retrait → **400** ; rôles C admin puis membre ; export JSON (URL signée) ; demande de suppression (outbox + audit) ; audit A = 10 actions, audit B = 0.
- **UI (Playwright)** : shell + 8 onglets, onboarding coché/envoyé, agent enregistré, source ajoutée, invitation envoyée (e-mail `delivered@resend.dev`), ticket créé, paramètres enregistrés, audit affiché, BYOK 6 fournisseurs + formulaire de modèle, **0 erreur console**, mobile 390 px sans débordement.
- **Nettoyage** : 0 compte QA, 0 tenant QA, 0 ticket/source/export/outbox/audit de test ; base d’origine : 3 tenants, 1 membre admin, 5 connaissances, 7 agents, catalogue 15.

### 14.3 Limites / Phase 2
- **Connexion Google (openid email profile)** : pas encore branchée — le lien magique Resend fonctionne ; le client OAuth Google doit être autorisé côté Supabase/Google (redirect URI) avant d’ajouter le bouton.
- **Sources** : PDF/DOCX non extraits automatiquement (texte, `.txt/.md/.csv`, URL) — prévu Phase 2.
- **Facturation** : lecture seule (pas de changement d’offre ni paiement dans `/app`) ; les paiements/forfaits existants restent intacts ; les reçus de devis ne sont pas rattachés à l’espace client (Lead/Devis).
- **Support** : tickets visibles côté client + alerte admin ; la réponse admin dans le fil du ticket reste à ajouter (Phase 2).
- **Cal.com** : lien toujours optionnel ; formulaire de demande de créneau actif ; webhook Cal.com prêt.
- Meta : liste d’attente VIP, validation en cours, sans date.


## 15. Simplification RDV (sans Cal.com) + connexion Google — RÉSULTAT (17/12/2026)

### 15.1 RDV interne simplifié (Cal.com abandonné)
- **`/studio-agence/rendez-vous`** : plus de Cal.com, plus de compte externe. Formulaire simple (nom, e-mail, entreprise, téléphone, créneau souhaité, message, consentement) → Edge `rdv-request` (honeypot, rate-limit 5/h/IP hachée) → lead `rdv_planifie` + `appointment` source `manuel`, notes « Demande de créneau — à confirmer », alerte Telegram `appointment_new` (`Demande de créneau (à confirmer)`).
- **Admin `/admin/devis`** : plus de champ/webhook Cal.com ; réglages devis (acompte, validité, conditions) ; section « Rendez-vous » avec boutons **Confirmer**, **Effectué**, **Annuler** → Edge `appointment_update` : mise à jour, lead synchronisé, **e-mail Resend** de confirmation/annulation au client, audit ; après confirmation, notes « Rendez-vous confirmé » et libellé « Planifié ».
- **Sans Cal.com** : coût zéro, aucune configuration externe. `calcom-webhook` reste déployé (legacy, inutilisé) et les intégrations Google OAuth du relay (`/google/callback`) ne sont pas touchées.
- **Tests** : formulaire public → demande `909180D3` (aucune mention Cal.com) ; admin confirme → `email_sent: true`, lead `rdv_planifie` ; annule → `email_sent: true`, RDV `annule`, lead `contacte` ; UI admin : 1 RDV, boutons Confirmer/Effectué/Annuler, 0 erreur ; `appointment_update` confirmé → notes « Rendez-vous confirmé » ; base nettoyée.

### 15.2 Connexion Google (openid email profile uniquement)
- **Bouton « Continuer avec Google »** sur la page de connexion `/app`. Flux **sans provider Supabase Google** et **sans modifier le client OAuth existant** : le **redirect URI déjà autorisé** `https://e-booklive.offboard-hub.com` (racine, présent dans le client Google) est utilisé.
- **Edge `app-google-auth`** : `action=start` → URL Google (`scope=openid email profile`, `state` signé HMAC + expiration 10 min) ; le serveur distingue `state` préfixé `ga.` (→ `/app/google-callback.html`) des intégrations Google existantes (`/google/callback`) ; `callback` → échange du code (client_secret côté Edge), vérification `tokeninfo` (aud, iss, exp, email_verified), création/retrouvaille de l’utilisateur Supabase Auth par e-mail vérifié, puis **lien magique à usage unique** → session Supabase → `/app/`.
- **Secrets** : `GOOGLE_LOGIN_CLIENT_ID`, `GOOGLE_LOGIN_CLIENT_SECRET`, `GOOGLE_LOGIN_STATE_SECRET`, `GOOGLE_LOGIN_REDIRECT_URI=https://e-booklive.offboard-hub.com` (client ID/secret du client Google existant, identiques au JSON local ; aucune clé dans le code).
- **Sécurité** : state HMAC anti-CSRF, redirection uniquement interne (`/app/google-callback.html`, `/app/`), scopes minimaux, e-mail Google vérifié obligatoire, aucun accès Gmail/Drive/Agenda, aucune modification du flux OAuth des intégrations.
- **Tests** : `start` → URL Google correcte (redirect_uri = racine, scope = `openid email profile`, client existant, state `ga.…`) ; callback state invalide → **400** ; faux code → refus Google **400** ; racine `/?code&state=ga.…` → **302 `/app/google-callback.html`** ; autre state → `/google/callback` (intégration préservée) ; bouton présent et clic → redirection `accounts.google.com`. **Connexion Google réelle à valider par l’utilisatrice** (nécessite son compte Google) ; si erreur, vérifier que `https://e-booklive.offboard-hub.com` (sans slash) reste bien dans les « Authorized redirect URIs » du client Google.
- **Confidentialité** : §2.1 complété (Google login : e-mail, nom, photo ; scopes openid email profile uniquement) ; §6 : prise de rendez-vous interne, Cal.com/Calendly retirés.
- **Coûts** : OpenRouter `openai/gpt-oss-20b` (modèle économique) utilisé pour la revue sécurité du flux Google/RDV ; aucun abonnement calendrier.


## 16. Reste Phase 1 + audit A→Z + revue OpenRouter — RÉSULTAT (17/12/2026)

### 16.1 Réponses aux tickets (client ↔ admin)
- **Table `ticket_replies`** (migration 045) : fil de messages `client`/`admin`, RLS lecture membre/admin ; **insert direct client retiré** (migration 046) après audit → toutes les écritures passent par les Edge (service_role).
- **`/app` → Aide** : fil complet (messages client + réponses équipe), formulaire « Répondre à l’équipe » ; une réponse client rouvre un ticket fermé (`en_cours`) ; alerte Telegram `ticket_reply_admin` (outbox + notify).
- **Admin `/admin/tickets`** (nouvelle page, lien depuis `/admin`, `/admin/demandes`, `/admin/devis`) : liste des tickets (client, demandeur, priorité, statut), fil, réponse **enregistrée + e-mail Resend au client**, statut Fermer / Reprendre / Rouvrir, actualisation auto 20 s, 0 erreur console.
- **Testé** : ticket client → réponse admin (`email_sent: true` avec `delivered@resend.dev`) → visible côté client (1 réponse) → réponse client → outbox `ticket_reply_admin: sent` → clôture ; UI `/app` Aide : 2 réponses, 0 erreur ; UI `/admin/tickets` : carte + fil + formulaire, 0 erreur, aucune mention Cal.com.

### 16.2 Import fichiers PDF / DOCX / TXT / MD / CSV
- **`app-source-upload`** (Edge) : owner/admin, 12 Mo max, extraction **PDF (unpdf)**, **DOCX (JSZip + XML)**, TXT/MD/CSV ; découpage en morceaux de 7 500 caractères, limite 60 connaissances, collection + `client_sources` + `agence_knowledge` + stockage privé **`client-sources`** ; suppression de source = connaissances + collection + fichier.
- **`/app` → Sources** : carte « Importer un fichier » (titre optionnel, formats, 12 Mo), note PDF scanné, liste et suppression ; l’ancien import `.txt` reste disponible.
- **Testé** : `recu-acompte.pdf` → 1 connaissance ; `qa-source-test.docx` → 1 connaissance (texte « Politique de retour QA ») ; liste 2 sources ; suppression → 0 connaissance, stockage `client-sources` vide. UI : input accept `.pdf,.docx,.txt,.md,.csv`, 0 erreur.

### 16.3 Audit A→Z (mesuré)
- **Routes** : `/`, `/studio-agence`, `/studio-agence/rendez-vous`, `/app`, `/app/google-callback.html`, `/admin`, `/admin/demandes`, `/admin/devis`, `/admin/tickets`, `/confidentialite`, `/devis-paiement.html`, `/youcanpay.html`, `/robots.txt`, `/sitemap.xml` → 200 ; `/studio-agence/espace` → **301 `/app`** ; `/app`, `/admin*`, `/devis-paiement`, `/youcanpay` → **noindex** ; CSP présente partout ; robots désactive `/admin` et `/app` ; sitemap 18 URLs ; `/studio-agence` : pas de mention Cal.com, pas de « 5 agents », pas de « sous 7 jours », packs Starter/Business/Scale présents.
- **RLS** : 15/15 tables client sans fuite en anon (réponses `[]`) ; RLS activée sur 15 tables ; politiques vérifiées ; buckets `factures`, `exports`, `client-sources` **privés** ; realtime = appointments, invoices, leads, quote_payments, quotes, tickets, waitlist_options.
- **Edge non authentifiées** : `app-api`, `admin-tickets`, `devis-admin`, `client-byok`, `app-source-upload` → **401** ; `quote-public` faux token → 404 ; `calcom-webhook` non signé → 401 ; `app-google-auth` start → 200 (Google, state `ga.`).
- **Secrets** : 65 secrets Edge ; Google login (4), BYOK_ENC_KEY, Resend, Telegram admin, DeepSeek, OpenRouter présents ; `TOKEN_BOT_TELEGRAM_ADMIN`/`ID_BOT_TELEGRAM` restent dans l’env VPS du relais/cron (pas nécessaires côté Edge).
- **VPS** : `e-booklive`, `relay`, timers `agence-telegram.timer` et `agence-automation.timer` actifs ; ports 3000/3001 ; aucune page publique ne mentionne Cal.com (hors confidentialité qui précise qu’il n’est plus utilisé).
- **Base** : migrations 037→046 ; catalogue 15 (3 essentiel / 9 connecté / 3 sur-mesure) ; pricing 3 ; 3 tenants, 1 membre admin, 2 profils réels, 5 connaissances, 7 agents ; **0 ticket/réponse/source/RDV/devis/lead/outbox/audit** ; aucun compte QA.
- **Correctifs issus de l’audit** : (1) `ticket_replies` insert direct supprimé (migration 046) ; (2) ancien `/studio-agence/espace` → 301 `/app` ; (3) lien « espace client » des nouveaux clients (`agence-lead`) pointe désormais vers `/app` (connexion e-mail/Google) ; (4) confidentialité complétée (fichiers sources, support, audit) ; (5) lien Tickets dans la nav admin.

### 16.4 Revue OpenRouter (modèles économiques)
- **`openai/gpt-oss-20b`** utilisé pour deux revues : sécurité/multi-tenant et produit/cohérence (fichiers `pub/qa/openrouter_audit_*.txt`, non versionnés).
- **Retenu** : (a) session admin dans `localStorage` sans MFA = risque résiduel à traiter (Phase 2 : cookies HttpOnly + MFA/TOTP) ; (b) absence de rate-limit sur `app-api`/`admin-tickets` = risque résiduel (Phase 2) ; (c) accessibilité (landmarks/skip-link) à renforcer.
- **Écarté après vérification** : « ajouter une ETA aux listes d’attente / Sur mesure » → **interdit par la consigne** (aucune date promise) ; « synchronisation calendrier / double réservation » → le RDV interne est une **demande** confirmée par l’admin, pas un calendrier temps réel ; « endpoint contact admin sans MFA » → **n’existe pas** ; résumé paiement → le devis/public affiche déjà le détail, acompte et montant.
- Coûts : revues sur un petit modèle OpenRouter (quelques milliers de tokens), **aucun abonnement Cal.com**.

### 16.5 Risques résiduels / Phase 2
- **Sécurité** : MFA admin + cookies HttpOnly, rate-limit Edge, journalisation centralisée, scan antivirus des uploads (les fichiers sont privés, 12 Mo, extraction texte uniquement).
- **Produit** : suppression = demande traitée manuellement (pas de purge automatique) ; un utilisateur = un espace en Phase 1 ; facturation en lecture seule ; Meta = liste d’attente sans date ; sur mesure = liste d’attente/sur devis sans date ; PDF scannés non OCR ; pas de calendrier externe (choix assumé).
- **Legacy** : `calcom-webhook` reste déployé mais inutilisé ; `web/studio-agence/espace.html` reste sur disque mais redirigé.


## 17. Phase 2 — durcissement, OpenRouter, CV & go/no-go (17/12/2026)

- **Rate-limit** : migration 047 (`edge_rate_limits` + `consommer_quota`), appliqué à app-api / admin-tickets / devis-admin / upload / Google ; testé 429 + retour 200.
- **Sessions admin** : `sessionStorage` + verrouillage 20 min ; migration legacy testée ; MFA/TOTP + HttpOnly = Phase 3.
- **Leads CSV** : export `/app` owner/admin testé (téléchargement, BOM, en-tête).
- **OpenRouter** : `OPENROUTER_MODEL=openai/gpt-oss-20b` ; helper testé Edge 200/949 ms ; secours DeepSeek dans Kit Business, CV, Awa boutique ; ordre DeepSeek → OpenRouter → Gemini ; DeepSeek reste primaire.
- **CV** : ancien bandeau (image supprimée) retiré ; route `/cv-africa` ; 16 coquilles alignées (3 agents ouverts, Meta en liste d’attente) ; rebuild Flutter déployé ; vérifié desktop/mobile 0 erreur/débordement ; captures dans `pub/qa/`.
- **Revue OpenRouter finale** : « OUI avec réserves » (supervision, MFA/cookies, paiement réel) → **OUI pour recevoir des clients** avec ces réserves documentées ; voir README §22.4.


## 18. Phase 3 — MFA TOTP/cookies admin, multi-clients, facturation self-service (17/12/2026)

- **Admin** : cookies HttpOnly (`__Host-el_at/rt/mfa`), gate serveur, login/mot de passe/lien magique, MFA TOTP (QR + clé, cookie HMAC 8 h), proxy `/api/admin/<fn>`, shim pages, verrouillage 20 min effectif via logout, rate-limit login/MFA, logout. Testé de bout en bout (login → MFA → 4 pages → logout ; 0 requête en erreur ; non-admin 403 ; mauvais code 401). Secrets/QR hors dépôt (`/opt/e-booklive/admin-auth.env`, `admin-mfa-qr.png`).
- **Multi-clients** : `spaces`, `x-client-id` validé, invitations activées, invitation inter-espaces, sélecteur `/app`, BYOK/upload par espace. Testé A/B/C (404 hors espace, 403 BYOK membre, switch UI mémorisé).
- **Facturation self-service** : `billing_checkout` réutilise `agence-checkout` (YouCan/SasPay), abonnement pending + audit ; testé Starter 390 MAD → `youcanpay.html?token=…` ; UI ok ; aucun encaissement réel.
- **OpenRouter** : `openai/gpt-oss-20b` — architecture auth solide, risques : Bearer direct Edge (résiduel), self-service (livré), paiement réel (cliente). **Prêt à recevoir des clients**, sous réserve du test de paiement réel et de Meta/liste d’attente.


## 19. Phase 4 — OpenRouter principal, mot de passe admin, pipeline APK/mobile, Caddy (17/12/2026)

- **OpenRouter principal** : routage par tâche (gpt-oss-20b ; kit_livre = gemini-2.5-flash-lite), DeepSeek secours puis Gemini ; Kit, CV, Awa, agence-chat, prospection, relais ; testé (agence-chat moteur OpenRouter, relais provider OpenRouter, Awa 200) ; prompts Awa/relais corrigés (390/890/1790, 3 agents, Meta waitlist).
- **Mot de passe admin** : `/admin/login` → code e-mail 6 chiffres (HMAC 10 min, Resend) → nouveau mot de passe → connexion + TOTP ; testé (code/reset/login nouveau/ancien refusé).
- **APK** : `flutter analyze` vert (code mort retiré), 60/60 tests, workflow cache Gradle + dart-defines + contrôle taille, runs 66, 67 et **68 (ba6bee6) success**, artefact **29,57 Mo** ; analyse + 60/60 tests + APK verts.
- **Mobile** : fermeture menu puis navigation différée, fallback route initiale Android, rebuild web ; routes CV/Ebooks directes OK mobile ; pas de cookies dans l'APK (admin web-only, Supabase SDK).
- **Caddy** : HSTS + en-têtes sécurité, `caddy validate`/reload OK, script `deploy_web.sh`.
- **Sécurité** : aucun secret suivi, RLS complète, TOTP/cookies durcis ; résiduel documenté (Bearer direct Edge, CORS `*`, pas de backup codes, applicationId/signing release, paiement réel, Meta).

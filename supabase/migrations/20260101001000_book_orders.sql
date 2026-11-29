-- ============================================================================
--  BOOK ORDERS — 3 produits par métier (livre, prompts, sheet) + pack
--  Les commandes existantes (kits / Studio) restent intactes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. DONNÉES SOURCES (injectées dans les prompts IA)
-- ----------------------------------------------------------------------------
create table if not exists public.sources_data (
  id uuid primary key default gen_random_uuid(),
  pays_code text not null,
  metier_code text not null,
  chiffre text not null,
  libelle text,
  source text not null,
  annee integer not null,
  created_at timestamptz not null default now()
);

create index if not exists sources_data_pays_metier_idx
  on public.sources_data (pays_code, metier_code);

alter table public.sources_data enable row level security;

drop policy if exists "sources_data_read" on public.sources_data;
create policy "sources_data_read" on public.sources_data
  for select to anon, authenticated using (true);

-- ----------------------------------------------------------------------------
-- 2. COMMANDES LIVRE (liées à la commande de paiement)
-- ----------------------------------------------------------------------------
create table if not exists public.book_orders (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  email text not null,
  prenom text,
  nom_projet text not null,
  metier_code text not null,
  metier_label text,
  activite text,
  description text,
  pays_code text not null,
  pays_label text,
  devise text not null default 'XOF',
  montant_fcfa integer not null,
  montant_local numeric(12, 2) not null,
  offre text not null check (offre in ('livre', 'prompts', 'sheet', 'pack')),
  access_token uuid not null default gen_random_uuid(),
  access_expires_at timestamptz not null default (now() + interval '30 days'),
  statut text not null default 'EN_ATTENTE' check (
    statut in ('EN_ATTENTE', 'PAYE', 'EN_COURS', 'LIVRE', 'ERREUR', 'ECHEC')
  ),
  paid_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists book_orders_user_id_idx on public.book_orders (user_id, created_at desc);
create index if not exists book_orders_email_idx on public.book_orders (lower(email));
create unique index if not exists book_orders_access_token_key on public.book_orders (access_token);

alter table public.book_orders enable row level security;

drop policy if exists "book_orders_select_own" on public.book_orders;
create policy "book_orders_select_own" on public.book_orders
  for select to authenticated using (user_id = auth.uid());

drop trigger if exists book_orders_touch_updated_at on public.book_orders;
create trigger book_orders_touch_updated_at
  before update on public.book_orders
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 3. PRODUITS GÉNÉRÉS (livre, prompts, sheet)
-- ----------------------------------------------------------------------------
create table if not exists public.book_products (
  id uuid primary key default gen_random_uuid(),
  book_order_id uuid not null references public.book_orders (id) on delete cascade,
  type text not null check (type in ('livre', 'prompts', 'sheet')),
  statut text not null default 'EN_ATTENTE' check (
    statut in ('EN_ATTENTE', 'EN_COURS', 'PRET', 'ERREUR')
  ),
  storage_path text,
  pdf_path text,
  web_path text,
  sheet_url text,
  preview_json jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (book_order_id, type)
);

create index if not exists book_products_order_idx on public.book_products (book_order_id);

-- Chaque chapitre est sauvegardé dès qu'il est prêt (reprise et audit).
create table if not exists public.book_chapters (
  id uuid primary key default gen_random_uuid(),
  book_product_id uuid not null references public.book_products (id) on delete cascade,
  numero integer not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (book_product_id, numero)
);

alter table public.book_chapters enable row level security;
-- Aucune policy client : lecture via service_role / endpoint protégé.

drop trigger if exists book_chapters_touch_updated_at on public.book_chapters;
create trigger book_chapters_touch_updated_at
  before update on public.book_chapters
  for each row execute function public.touch_updated_at();


alter table public.book_products enable row level security;

drop policy if exists "book_products_select_own" on public.book_products;
create policy "book_products_select_own" on public.book_products
  for select to authenticated using (
    exists (
      select 1 from public.book_orders o
      where o.id = book_order_id and o.user_id = auth.uid()
    )
  );

drop trigger if exists book_products_touch_updated_at on public.book_products;
create trigger book_products_touch_updated_at
  before update on public.book_products
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4. LIENS GOOGLE SHEETS (un modèle par métier + pays)
-- ----------------------------------------------------------------------------
create table if not exists public.sheet_links (
  id uuid primary key default gen_random_uuid(),
  metier_code text not null,
  pays_code text not null,
  url text not null,
  template_version text not null default 'v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (metier_code, pays_code)
);

alter table public.sheet_links enable row level security;

drop policy if exists "sheet_links_read" on public.sheet_links;
create policy "sheet_links_read" on public.sheet_links
  for select to anon, authenticated using (true);

drop trigger if exists sheet_links_touch_updated_at on public.sheet_links;
create trigger sheet_links_touch_updated_at
  before update on public.sheet_links
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 5. APERÇUS GRATUITS (cache par métier + pays)
-- ----------------------------------------------------------------------------
create table if not exists public.book_previews (
  id uuid primary key default gen_random_uuid(),
  metier_code text not null,
  pays_code text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (metier_code, pays_code)
);

alter table public.book_previews enable row level security;

drop policy if exists "book_previews_read" on public.book_previews;
create policy "book_previews_read" on public.book_previews
  for select to anon, authenticated using (true);

drop trigger if exists book_previews_touch_updated_at on public.book_previews;
create trigger book_previews_touch_updated_at
  before update on public.book_previews
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 6. STORAGE PRIVÉ POUR LES PDF
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-files', 'book-files', false, 52428800, array[
  'application/pdf',
  'text/html',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update set public = false;

-- Aucune policy storage publique : les fichiers sont servis par URL signée
-- créée côté serveur (service_role), avec expiration.

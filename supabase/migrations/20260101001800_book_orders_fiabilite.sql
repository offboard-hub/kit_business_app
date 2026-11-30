-- ============================================================================
--  FIABILITÉ DE LA GÉNÉRATION — tentatives et suivi de l'email.
--  Permet une reprise contrôlée après échec (max 5 tentatives) sans boucle
--  infinie, et évite les emails de livraison en double.
-- ============================================================================

alter table public.book_orders
  add column if not exists attempts integer not null default 0,
  add column if not exists locked_at timestamptz,
  add column if not exists delivered_email boolean not null default false,
  add column if not exists email_error text;

create index if not exists book_orders_statut_idx
  on public.book_orders (statut, updated_at);

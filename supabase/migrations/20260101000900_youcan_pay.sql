-- ============================================================================
--  YOUCAN PAY — jetons et transactions sur les commandes e-book
-- ============================================================================

alter table public.orders add column if not exists youcan_token_id text;
alter table public.orders add column if not exists youcan_transaction_id text;

create unique index if not exists orders_youcan_token_id_key
  on public.orders (youcan_token_id)
  where youcan_token_id is not null;

create unique index if not exists orders_youcan_transaction_id_key
  on public.orders (youcan_transaction_id)
  where youcan_transaction_id is not null;

comment on column public.orders.youcan_token_id is
  'Identifiant du token de paiement YouCan Pay créé côté serveur.';
comment on column public.orders.youcan_transaction_id is
  'Identifiant de la transaction YouCan Pay confirmée par webhook.';

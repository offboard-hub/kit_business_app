-- ============================================================================
--  e-booklive — PAIEMENT STUDIO VIA YOUCAN PAY
--  Migration idempotente.
-- ============================================================================

alter table public.studio_subscriptions
  add column if not exists youcan_token_id text;
alter table public.studio_subscriptions
  add column if not exists youcan_transaction_id text;

-- Le Pass Studio Live peut désormais être payé via YouCan Pay.
alter table public.studio_subscriptions
  drop constraint if exists studio_subscriptions_provider_check;
alter table public.studio_subscriptions
  add constraint studio_subscriptions_provider_check
  check (provider in ('saspay', 'youcan', 'paddle'));

create index if not exists studio_subscriptions_youcan_token_idx
  on public.studio_subscriptions (youcan_token_id)
  where youcan_token_id is not null;

comment on column public.studio_subscriptions.youcan_token_id is
  'Token de paiement YouCan Pay du Pass Studio Live.';
comment on column public.studio_subscriptions.youcan_transaction_id is
  'Transaction YouCan Pay confirmée pour le Pass Studio Live.';

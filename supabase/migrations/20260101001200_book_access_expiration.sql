-- ============================================================================
--  Expiration des liens d'accès aux produits (30 jours).
-- ============================================================================

alter table public.book_orders
  add column if not exists access_expires_at timestamptz;

update public.book_orders
set access_expires_at = created_at + interval '30 days'
where access_expires_at is null;

alter table public.book_orders
  alter column access_expires_at set default (now() + interval '30 days');

alter table public.book_orders
  alter column access_expires_at set not null;

-- ============================================================================
--  SITE COMME OFFRE SÉPARÉE + CAS 2 (activité déjà lancée)
-- ============================================================================

alter table public.book_orders drop constraint if exists book_orders_offre_check;
alter table public.book_orders add constraint book_orders_offre_check
  check (offre in ('livre', 'prompts', 'sheet', 'site', 'pack'));

alter table public.book_orders add column if not exists cas text not null default 'lancement';
alter table public.book_orders add column if not exists probleme text;

alter table public.book_orders drop constraint if exists book_orders_cas_check;
alter table public.book_orders add constraint book_orders_cas_check
  check (cas in ('lancement', 'activite_existante'));

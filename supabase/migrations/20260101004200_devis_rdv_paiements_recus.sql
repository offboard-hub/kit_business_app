-- ============================================================================
--  Étape 6 — RDV → devis → paiement unique / acompte+solde → reçu PDF → relances.
--  Tables existantes complétées ; aucun impact sur les abonnements/paiements agents.
-- ============================================================================
alter table public.quotes add column if not exists paye_acompte_at timestamptz;

alter table public.quote_payments
  add column if not exists checkout_token text,
  add column if not exists checkout_session text;

alter table public.invoices
  add column if not exists type text not null default 'unique' check (type in ('acompte','solde','unique')),
  add column if not exists payment_id uuid references public.quote_payments(id) on delete set null,
  add column if not exists lead_id uuid references public.leads(id) on delete set null,
  add column if not exists client_nom text,
  add column if not exists client_email text,
  add column if not exists details jsonb not null default '{}'::jsonb;
create unique index if not exists invoices_payment_unique on public.invoices (payment_id) where payment_id is not null;
create index if not exists invoices_quote_idx on public.invoices (quote_id);

-- Numérotation séquentielle (devis et reçus), sans collision.
create sequence if not exists public.devis_numero_seq start 1;
create sequence if not exists public.facture_numero_seq start 1;
create or replace function public.prochain_numero_devis() returns text
language sql volatile security definer set search_path = public as $$
  select 'DEV-' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY') || '-' || lpad(nextval('public.devis_numero_seq')::text, 4, '0');
$$;
create or replace function public.prochain_numero_facture() returns text
language sql volatile security definer set search_path = public as $$
  select 'REC-' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY') || '-' || lpad(nextval('public.facture_numero_seq')::text, 4, '0');
$$;
grant execute on function public.prochain_numero_devis() to service_role;
grant execute on function public.prochain_numero_facture() to service_role;

-- Bucket privé pour les reçus PDF (accès service_role + URL signées).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('factures', 'factures', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

-- Réglages du parcours devis.
insert into public.admin_settings (cle, valeur) values
 ('conditions_devis', '"Devis valable 14 jours. Acompte à la commande, solde avant mise en production. Prestations Studio Agence — e-booklive."'::jsonb),
 ('acompte_pourcentage_defaut', '50'::jsonb),
 ('lien_agenda', '""'::jsonb)
on conflict (cle) do nothing;

-- Realtime pour le funnel admin (RLS admin uniquement).
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quotes') then alter publication supabase_realtime add table public.quotes; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quote_payments') then alter publication supabase_realtime add table public.quote_payments; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'appointments') then alter publication supabase_realtime add table public.appointments; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'invoices') then alter publication supabase_realtime add table public.invoices; end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004200', 'devis_rdv_paiements_recus') on conflict do nothing;

-- ============================================================================
--  PRÉNOM CLIENT, NUMÉRO DE COMMANDE ANNuel, PERSONNALISATION DU KIT
--
--  • profiles.prenom / orders.prenom / kits.prenom
--  • orders.numero_commande : CMD-AAAA-0001, remis à zéro chaque année
--  • un seul numéro attribué côté serveur, jamais par le client
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PRÉNOM
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists prenom text;
alter table public.orders add column if not exists prenom text;
alter table public.kits add column if not exists prenom text;

-- Le trigger de création de profil récupère le prénom depuis les métadonnées
-- Supabase Auth (prenom ou full_name).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, prenom)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(
      new.raw_user_meta_data ->> 'prenom',
      new.raw_user_meta_data ->> 'full_name',
      ''
    )), '')
  )
  on conflict (id) do update
    set email = excluded.email,
        prenom = coalesce(public.profiles.prenom, excluded.prenom);
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. NUMÉRO DE COMMANDE CMD-AAAA-0001 (compteur par année)
-- ----------------------------------------------------------------------------
create table if not exists public.order_counters (
  annee integer primary key,
  dernier integer not null default 0
);

alter table public.order_counters enable row level security;
-- Aucune policy : table service_role uniquement.

create or replace function public.attribuer_numero_commande()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_annee integer := extract(year from now())::integer;
  v_numero integer;
begin
  insert into public.order_counters (annee, dernier)
  values (v_annee, 1)
  on conflict (annee) do update
    set dernier = public.order_counters.dernier + 1
  returning dernier into v_numero;

  new.numero_commande := format('CMD-%s-%s', v_annee, lpad(v_numero::text, 4, '0'));
  return new;
end;
$$;

alter table public.orders add column if not exists numero_commande text;

create unique index if not exists orders_numero_commande_key
  on public.orders (numero_commande)
  where numero_commande is not null;

drop trigger if exists orders_numero_commande on public.orders;
create trigger orders_numero_commande
  before insert on public.orders
  for each row execute function public.attribuer_numero_commande();

-- Reprise des commandes existantes (une seule par année).
with numerotees as (
  select id,
         extract(year from created_at)::integer as annee,
         row_number() over (
           partition by extract(year from created_at)
           order by created_at
         ) as rang
  from public.orders
  where numero_commande is null
)
update public.orders o
set numero_commande = format('CMD-%s-%s', n.annee, lpad(n.rang::text, 4, '0'))
from numerotees n
where o.id = n.id;

-- Synchroniser le compteur avec les commandes déjà numérotées.
insert into public.order_counters (annee, dernier)
select extract(year from created_at)::integer, count(*)::integer
from public.orders
where numero_commande is not null
group by 1
on conflict (annee) do update
  set dernier = greatest(public.order_counters.dernier, excluded.dernier);

revoke all on function public.attribuer_numero_commande() from public;
grant execute on function public.attribuer_numero_commande() to service_role;

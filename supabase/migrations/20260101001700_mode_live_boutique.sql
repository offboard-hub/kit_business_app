-- ============================================================================
--  MODE LIVE BOUTIQUE — activation temporaire par l'administrateur.
--
--  • Une seule ligne d'état (id = true).
--  • Pendant le mode live : remise de 5 à 10 % sur le Pack Complet pendant
--    2 à 3 heures ; l'administrateur peut acheter en démonstration (gratuit).
--  • Lecture publique de l'état via `boutique_live_etat()` ; les écritures
--    passent uniquement par l'Edge Function admin (service_role).
-- ============================================================================

create table if not exists public.boutique_mode_live (
  id boolean primary key default true check (id),
  actif boolean not null default false,
  remise_pct integer not null default 5 check (remise_pct between 5 and 10),
  started_at timestamptz,
  ends_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

insert into public.boutique_mode_live (id)
values (true)
on conflict (id) do nothing;

alter table public.boutique_mode_live enable row level security;

drop policy if exists "boutique_mode_live_read" on public.boutique_mode_live;
create policy "boutique_mode_live_read" on public.boutique_mode_live
  for select to anon, authenticated using (true);

-- État public : inactif automatiquement après `ends_at`.
create or replace function public.boutique_live_etat()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'actif', (actif and ends_at is not null and ends_at > now()),
    'remise_pct', case
      when actif and ends_at is not null and ends_at > now() then remise_pct
      else 0
    end,
    'ends_at', case
      when actif and ends_at is not null and ends_at > now() then ends_at
      else null
    end
  )
  from public.boutique_mode_live
  where id = true;
$$;

grant execute on function public.boutique_live_etat() to anon, authenticated;

-- Les achats de démonstration administrateur utilisent le provider `admin`.
alter table public.orders drop constraint if exists orders_provider_check;
alter table public.orders add constraint orders_provider_check
  check (provider in ('saspay', 'youcan', 'paddle', 'admin'));

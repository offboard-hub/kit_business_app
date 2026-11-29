-- ============================================================================
--  MUR DES ENTREPRENEURS — retours de ceux qui ont déjà lancé leur activité.
--  Les messages ne sont visibles qu'après publication (statut = PUBLIE).
-- ============================================================================

create table if not exists public.entrepreneur_stories (
  id uuid primary key default gen_random_uuid(),
  prenom text not null,
  email text,
  pays_code text not null,
  pays_label text,
  metier_code text not null,
  metier_label text,
  anciennete text,
  message text not null,
  consent_publication boolean not null default false,
  statut text not null default 'EN_ATTENTE' check (
    statut in ('EN_ATTENTE', 'PUBLIE', 'MASQUE')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists entrepreneur_stories_statut_idx
  on public.entrepreneur_stories (statut, created_at desc);

alter table public.entrepreneur_stories enable row level security;

drop policy if exists "entrepreneur_stories_public_read" on public.entrepreneur_stories;
create policy "entrepreneur_stories_public_read" on public.entrepreneur_stories
  for select to anon, authenticated using (statut = 'PUBLIE');

-- Aucune policy d'insertion : les messages passent par l'Edge Function
-- `publier-temoignage`, qui valide et met en attente de modération.

drop trigger if exists entrepreneur_stories_touch_updated_at on public.entrepreneur_stories;
create trigger entrepreneur_stories_touch_updated_at
  before update on public.entrepreneur_stories
  for each row execute function public.touch_updated_at();

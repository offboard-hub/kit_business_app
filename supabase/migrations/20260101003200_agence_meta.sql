-- 16/12/2026 — Meta / Instagram : journal des demandes de suppression de données
create table if not exists public.agence_meta_deletions (
  id uuid primary key default gen_random_uuid(),
  meta_user_id text,
  confirmation_code text not null unique,
  statut text not null default 'recu' check (statut in ('recu','traite')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.agence_meta_deletions enable row level security;
drop policy if exists agence_meta_deletions_admin on public.agence_meta_deletions;
create policy agence_meta_deletions_admin on public.agence_meta_deletions for select to authenticated using (public.is_admin());

-- ============================================================================
--  e-booklive — JOURNAL DES QUESTIONS SANS RÉPONSE (Studio Live)
--  Migration idempotente.
--
--  Objectif : quand le chat IA (DeepSeek/Gemini) n'a pas l'information dans la
--  fiche du vendeur/coach, la question est enregistrée ici pour que l'hôte la
--  voie dans sa régie et complète sa fiche (Vitrine Miroir) en un clic.
--
--  Règle de sécurité : écriture exclusivement par le service_role (Edge Functions
--  live-auto-chat / relais). Lecture réservée au propriétaire de l'abonnement.
-- ============================================================================

create table if not exists public.questions_sans_reponse (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid null
    references public.studio_subscriptions (id) on delete cascade,
  user_id uuid null references auth.users (id) on delete set null,
  session_id uuid null
    references public.studio_live_sessions (id) on delete cascade,
  room_id text,
  question text not null,
  source text not null default 'chat',
  platform text,
  statut text not null default 'NOUVELLE',
  created_at timestamptz not null default now(),
  constraint questions_sans_reponse_source_check check (source in ('chat', 'whatsapp')),
  constraint questions_sans_reponse_statut_check
    check (statut in ('NOUVELLE', 'TRAITEE', 'IGNOREE'))
);

create index if not exists questions_sans_reponse_subscription_idx
  on public.questions_sans_reponse (subscription_id, created_at desc);
create index if not exists questions_sans_reponse_user_idx
  on public.questions_sans_reponse (user_id, created_at desc);
create index if not exists questions_sans_reponse_room_idx
  on public.questions_sans_reponse (room_id, created_at desc);

comment on table public.questions_sans_reponse is
  'Questions posées au chat IA sans réponse exploitable : à compléter par l''hôte.';
comment on column public.questions_sans_reponse.statut is
  'NOUVELLE (par défaut), TRAITEE (fiche complétée) ou IGNOREE.';

-- ----------------------------------------------------------------------------
--  RLS : lecture par le propriétaire, écriture service_role uniquement.
-- ----------------------------------------------------------------------------
alter table public.questions_sans_reponse enable row level security;

drop policy if exists "questions_sans_reponse_owner_read" on public.questions_sans_reponse;
create policy "questions_sans_reponse_owner_read" on public.questions_sans_reponse
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      coalesce(auth.jwt() ->> 'email', '') <> ''
      and exists (
        select 1
        from public.studio_subscriptions s
        where s.id = questions_sans_reponse.subscription_id
          and lower(s.email) = lower(auth.jwt() ->> 'email')
      )
    )
  );

grant select on public.questions_sans_reponse to authenticated;
grant select, update on public.questions_sans_reponse to authenticated;
grant all on public.questions_sans_reponse to service_role;

-- L'hôte peut marquer une question TRAITEE/IGNOREE (compléter la fiche).
drop policy if exists "questions_sans_reponse_owner_update" on public.questions_sans_reponse;
create policy "questions_sans_reponse_owner_update" on public.questions_sans_reponse
  for update to authenticated
  using (
    user_id = auth.uid()
    or (
      coalesce(auth.jwt() ->> 'email', '') <> ''
      and exists (
        select 1
        from public.studio_subscriptions s
        where s.id = questions_sans_reponse.subscription_id
          and lower(s.email) = lower(auth.jwt() ->> 'email')
      )
    )
  )
  with check (
    user_id = auth.uid()
    or (
      coalesce(auth.jwt() ->> 'email', '') <> ''
      and exists (
        select 1
        from public.studio_subscriptions s
        where s.id = questions_sans_reponse.subscription_id
          and lower(s.email) = lower(auth.jwt() ->> 'email')
      )
    )
  );

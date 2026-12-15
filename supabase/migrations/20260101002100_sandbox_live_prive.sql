-- ============================================================================
--  e-booklive — SANDBOX : LIVE PRIVÉ (essai 3 jours)
--  Migration idempotente.
--
--  En Sandbox (essai 3 jours), la salle reste privée : accès par lien
--  d'invitation uniquement (test/aperçu). Aucun lien spectateur public,
--  aucune diffusion publique Owncast. Seul l'abonnement payé (30 jours)
--  débloque la salle publique.
-- ============================================================================

create or replace function public.studio_session_publique(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.studio_live_sessions s
    join public.studio_subscriptions a on a.id = s.subscription_id
    where s.id = p_session_id
      and s.statut in ('PRET', 'EN_DIRECT')
      and a.status = 'ACTIF'
      and (a.expires_at is null or a.expires_at > now())
  );
$$;

revoke all on function public.studio_session_publique(uuid) from public;
grant execute on function public.studio_session_publique(uuid) to anon, authenticated, service_role;

comment on function public.studio_session_publique(uuid) is
  'Vrai uniquement pour les salles d''abonnement PAYÉ actif (PRET/EN_DIRECT). Les salles d''essai (subscription_id null) restent privées : accès par lien d''invitation.';

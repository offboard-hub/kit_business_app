-- ============================================================================
--  e-booklive — CORRECTION ACCÈS STUDIO (essai / sandbox)
--  Migration idempotente.
--
--  La migration 023 avait redéfini `acces_studio()` en lisant l'ancienne table
--  `studio_trials`, alors que les essais réels sont créés dans
--  `live_subscriptions` (migration 007). Les policies RLS des sessions et des
--  messages du Studio utilisent `acces_studio()` : un nouvel essayeur ne
--  pouvait donc ni créer sa session ni lire son chat.
--
--  Cette migration remet `live_subscriptions` comme source de vérité pour
--  l'essai, tout en conservant l'accès admin et l'abonnement payé actif.
-- ============================================================================

create or replace function public.acces_studio(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.profiles p
      where p.id = p_user and p.is_admin = true
    )
    or exists (
      select 1 from public.studio_subscriptions s
      where s.user_id = p_user
        and s.status = 'ACTIF'
        and (s.expires_at is null or s.expires_at > now())
    )
    or exists (
      select 1 from public.live_subscriptions t
      where t.user_id = p_user
        and t.is_trial = true
        and t.trial_ends_at > now()
    );
$$;

revoke all on function public.acces_studio(uuid) from public;
grant execute on function public.acces_studio(uuid) to authenticated, service_role;

comment on function public.acces_studio(uuid) is
  'Accès Studio Live : admin (pilote) OU abonnement payé actif OU essai 3 jours non expiré (live_subscriptions).';

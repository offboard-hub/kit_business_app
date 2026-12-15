-- ============================================================================
--  e-booklive — ACCÈS ADMIN AU STUDIO LIVE (mode pilote, sans paiement)
--  Migration idempotente.
--
--  L'administrateur (profiles.is_admin = true) a accès au Studio Live sans
--  abonnement payé ni essai : il peut piloter la régie, créer des sessions,
--  lancer le direct et gérer la Vitrine Miroir.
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
      select 1 from public.studio_trials t
      where t.user_id = p_user
        and t.ends_at > now()
    );
$$;

revoke all on function public.acces_studio(uuid) from public;
grant execute on function public.acces_studio(uuid) to authenticated, service_role;

comment on function public.acces_studio(uuid) is
  'Accès Studio Live : admin (pilote) OU abonnement payé actif OU essai non expiré.';

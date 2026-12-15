-- ============================================================================
--  e-booklive — DURCISSEMENT ACCÈS STUDIO / PROFILS
--  Migration idempotente (15/12/2026).
-- ============================================================================

-- 1. CRITIQUE : un utilisateur ne doit plus pouvoir modifier is_admin/credits.
drop policy if exists "Users can update own profile" on public.profiles;
revoke update on table public.profiles from anon, authenticated;

create or replace function public.profil_protege()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Seul service_role (Edge Functions / scripts admin) peut modifier ces rôles.
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.is_admin := false;
      new.credits := 0;
    elsif tg_op = 'UPDATE' then
      new.is_admin := old.is_admin;
      new.credits := old.credits;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profil_protege on public.profiles;
create trigger trg_profil_protege
  before insert or update on public.profiles
  for each row execute function public.profil_protege();

-- 2. Une session ne peut être liée qu'à un abonnement ACTIF du propriétaire.
drop policy if exists studio_live_sessions_owner_all on public.studio_live_sessions;
create policy studio_live_sessions_owner_all
  on public.studio_live_sessions
  for all
  to authenticated
  using (user_id = auth.uid() and acces_studio())
  with check (
    user_id = auth.uid()
    and acces_studio()
    and (
      subscription_id is null
      or exists (
        select 1
        from public.studio_subscriptions s
        where s.id = studio_live_sessions.subscription_id
          and s.status = 'ACTIF'
          and (s.expires_at is null or s.expires_at > now())
          and (
            s.user_id = auth.uid()
            or (
              coalesce(auth.jwt() ->> 'email', '') <> ''
              and lower(s.email) = lower(auth.jwt() ->> 'email')
            )
          )
      )
    )
  );

-- 3. Salle publique : abonnement ACTIF du propriétaire, ou admin.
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
    where s.id = p_session_id
      and s.statut in ('PRET', 'EN_DIRECT')
      and (
        exists (
          select 1
          from public.profiles p
          where p.id = s.user_id and p.is_admin = true
        )
        or exists (
          select 1
          from public.studio_subscriptions a
          where a.id = s.subscription_id
            and a.status = 'ACTIF'
            and (a.expires_at is null or a.expires_at > now())
        )
      )
  );
$$;

-- 4. Guide : uniquement avec un abonnement ACTIF non expiré.
drop policy if exists studio_guides_select_own on public.studio_guides;
create policy studio_guides_select_own
  on public.studio_guides
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.studio_subscriptions s
      where s.id = studio_guides.subscription_id
        and s.status = 'ACTIF'
        and (s.expires_at is null or s.expires_at > now())
        and (
          s.user_id = auth.uid()
          or (
            coalesce(auth.jwt() ->> 'email', '') <> ''
            and lower(s.email) = lower(auth.jwt() ->> 'email')
          )
        )
    )
  );

-- 5. Réclamation d'un abonnement acheté sans compte : rattacher aussi les
--    anciennes sessions d'essai (subscription_id null) à l'abonnement actif.
create or replace function public.reclamer_abonnement_studio()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_abonnements int := 0;
  v_sessions int := 0;
  v_abo_actif uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'raison', 'non_connecte');
  end if;

  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is null or v_email = '' then
    return jsonb_build_object('ok', false, 'raison', 'email_absent');
  end if;

  update public.studio_subscriptions
     set user_id = v_uid
   where user_id is null
     and lower(email) = v_email;
  get diagnostics v_abonnements = row_count;

  select a.id into v_abo_actif
    from public.studio_subscriptions a
   where a.user_id = v_uid
     and a.status = 'ACTIF'
     and (a.expires_at is null or a.expires_at > now())
   order by a.expires_at desc nulls last
   limit 1;

  if v_abo_actif is not null then
    update public.studio_live_sessions
       set subscription_id = v_abo_actif
     where user_id = v_uid
       and (
         subscription_id is null
         or subscription_id in (
           select id from public.studio_subscriptions where user_id = v_uid
         )
       );
    get diagnostics v_sessions = row_count;
  end if;

  return jsonb_build_object('ok', true, 'abonnements', v_abonnements, 'sessions', v_sessions);
end;
$$;

revoke all on function public.reclamer_abonnement_studio() from public;
grant execute on function public.reclamer_abonnement_studio() to authenticated;

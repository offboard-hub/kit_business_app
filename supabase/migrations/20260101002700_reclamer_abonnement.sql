-- ============================================================================
--  e-booklive — RÉCLAMATION D'UN ABONNEMENT STUDIO ACHETÉ SANS COMPTE
--  Migration idempotente.
-- ============================================================================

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

  update public.studio_live_sessions s
     set user_id = v_uid
    from public.studio_subscriptions a
   where s.subscription_id = a.id
     and a.user_id = v_uid
     and s.user_id is null;
  get diagnostics v_sessions = row_count;

  return jsonb_build_object('ok', true, 'abonnements', v_abonnements, 'sessions', v_sessions);
end;
$$;

revoke all on function public.reclamer_abonnement_studio() from public;
grant execute on function public.reclamer_abonnement_studio() to authenticated;

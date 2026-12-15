-- ============================================================================
--  e-booklive — COMPTEUR DE CLICS VITRINE MIROIR
--  Migration idempotente.
-- ============================================================================

create or replace function public.incrementer_clic_vitrine(p_session uuid, p_index int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_index is null or p_index < 0 then return false; end if;
  update public.studio_live_sessions
     set vitrine = jsonb_set(
       vitrine,
       array[p_index::text, 'clics'],
       to_jsonb(coalesce((vitrine -> p_index ->> 'clics')::int, 0) + 1),
       true
     )
   where id = p_session
     and jsonb_typeof(vitrine -> p_index) = 'object';
  return found;
end;
$$;

revoke all on function public.incrementer_clic_vitrine(uuid, int) from public;
grant execute on function public.incrementer_clic_vitrine(uuid, int) to anon, authenticated, service_role;

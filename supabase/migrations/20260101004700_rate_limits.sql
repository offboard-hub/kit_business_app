-- ============================================================================
--  Phase 2 — limitation de débit des Edge sensibles (DB partagée entre isolats).
--  Bucket = utilisateur ou IP ; fenêtre fixe ; purge opportuniste 24 h.
-- ============================================================================
create table if not exists public.edge_rate_limits (
  bucket text not null,
  fenetre timestamptz not null,
  compteur integer not null default 0,
  primary key (bucket, fenetre)
);
alter table public.edge_rate_limits enable row level security;
revoke all on table public.edge_rate_limits from anon, authenticated;

create or replace function public.consommer_quota(p_bucket text, p_limite integer, p_fenetre_sec integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fenetre timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(p_fenetre_sec, 1)) * greatest(p_fenetre_sec, 1));
  v_compteur integer;
begin
  if p_bucket is null or length(p_bucket) = 0 or p_limite is null or p_limite < 1 then
    return true;
  end if;
  insert into public.edge_rate_limits (bucket, fenetre, compteur)
  values (left(p_bucket, 200), v_fenetre, 1)
  on conflict (bucket, fenetre) do update set compteur = public.edge_rate_limits.compteur + 1
  returning compteur into v_compteur;
  delete from public.edge_rate_limits where fenetre < now() - interval '1 day';
  return v_compteur <= p_limite;
end;
$$;
revoke all on function public.consommer_quota(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consommer_quota(text, integer, integer) to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004700', 'rate_limits') on conflict do nothing;

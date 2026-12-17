-- ============================================================================
--  Étape 4 — Admin Demandes / Intérêt : notes, seuil, alerte seuil, Realtime.
-- ============================================================================
alter table public.waitlist_options
  add column if not exists notes_admin text,
  add column if not exists contacted_at timestamptz,
  add column if not exists converted_at timestamptz;

alter table public.leads add column if not exists notes_admin text;

-- Trigger : alerte quand une option atteint le seuil d'intérêt (une seule fois par option).
create or replace function public.waitlist_seuil_alerte() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_seuil int; v_count int; v_nom text;
begin
  select coalesce((valeur #>> '{}')::int, 10) into v_seuil from public.admin_settings where cle = 'seuil_interet';
  v_seuil := coalesce(v_seuil, 10);
  select count(*) into v_count from public.waitlist_options where option_id = new.option_id;
  if v_count >= v_seuil and not exists (select 1 from public.telegram_outbox where dedupe_key = 'seuil:' || new.option_id::text) then
    select nom into v_nom from public.catalog_items where id = new.option_id;
    insert into public.telegram_outbox (kind, payload, dedupe_key)
    values ('seuil_atteint', jsonb_build_object('option', coalesce(v_nom, 'Sur mesure'), 'option_id', new.option_id, 'count', v_count, 'seuil', v_seuil), 'seuil:' || new.option_id::text)
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_waitlist_seuil on public.waitlist_options;
create trigger trg_waitlist_seuil after insert on public.waitlist_options
  for each row execute function public.waitlist_seuil_alerte();

-- Realtime : diffuser les demandes et les leads aux admins (RLS appliquée par Realtime).
alter table public.waitlist_options replica identity full;
alter table public.leads replica identity full;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'waitlist_options') then
    alter publication supabase_realtime add table public.waitlist_options;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leads') then
    alter publication supabase_realtime add table public.leads;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tickets') then
    alter publication supabase_realtime add table public.tickets;
  end if;
end $$;

insert into public.admin_settings (cle, valeur) values ('seuil_interet', '10'::jsonb) on conflict (cle) do nothing;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004000', 'admin_demandes_seuil_realtime') on conflict do nothing;

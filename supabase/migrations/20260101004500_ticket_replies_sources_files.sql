-- ============================================================================
--  Phase 1 complète : réponses aux tickets + fichiers sources (PDF/DOCX/TXT).
-- ============================================================================
create table if not exists public.ticket_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  client_id uuid not null references public.agence_tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  auteur text not null check (auteur in ('client','admin')),
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists ticket_replies_ticket_idx on public.ticket_replies (ticket_id, created_at asc);
create index if not exists ticket_replies_client_idx on public.ticket_replies (client_id, created_at desc);
alter table public.ticket_replies enable row level security;
drop policy if exists "ticket_replies_lecture" on public.ticket_replies;
create policy "ticket_replies_lecture" on public.ticket_replies
  for select to authenticated using (public.est_membre(client_id) or public.est_admin_plateforme());
drop policy if exists "ticket_replies_client_insert" on public.ticket_replies;
create policy "ticket_replies_client_insert" on public.ticket_replies
  for insert to authenticated with check (public.est_membre(client_id) and auteur = 'client' and user_id = auth.uid());
drop policy if exists "ticket_replies_admin" on public.ticket_replies;
create policy "ticket_replies_admin" on public.ticket_replies
  for all to authenticated using (public.est_admin_plateforme()) with check (public.est_admin_plateforme());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-sources', 'client-sources', false, 15728640, array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/markdown','text/csv'])
on conflict (id) do nothing;

insert into supabase_migrations.schema_migrations (version, name)
values ('20260101004500', 'ticket_replies_sources_files') on conflict do nothing;

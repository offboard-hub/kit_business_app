-- ============================================================================
--  16/12/2026 — Phase 1 : snippet/widget public + onboarding
-- ============================================================================
alter table public.agence_tenants
  add column if not exists widget_key text,
  add column if not exists widget_enabled boolean not null default true,
  add column if not exists onboarding_status text not null default 'essai';

update public.agence_tenants
set widget_key = encode(gen_random_bytes(12), 'hex')
where widget_key is null;

alter table public.agence_tenants
  alter column widget_key set default encode(gen_random_bytes(12), 'hex'),
  alter column widget_key set not null;

create unique index if not exists agence_tenants_widget_key_idx on public.agence_tenants(widget_key);

-- Le widget public lit uniquement le tenant via la fonction Edge (service_role) ;
-- aucune policy anon n'est ajoutée sur agence_tenants.

-- ============================================================================
--  e-booklive — RELANCES ESSAI + MISE EN PAUSE
--  Migration idempotente.
-- ============================================================================

alter table public.live_subscriptions
  add column if not exists rappel_envoye boolean not null default false;
alter table public.live_subscriptions
  add column if not exists pause_envoyee boolean not null default false;

alter table public.studio_subscriptions
  add column if not exists pause_envoyee boolean not null default false;

-- Les essais déjà expirés ne doivent pas recevoir rétroactivement d'emails.
update public.live_subscriptions
  set rappel_envoye = true, pause_envoyee = true
  where trial_ends_at <= now();

update public.studio_subscriptions
  set pause_envoyee = true
  where status <> 'ACTIF' or (expires_at is not null and expires_at <= now());

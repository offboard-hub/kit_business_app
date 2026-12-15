-- ============================================================================
--  e-booklive — RELANCES EMAIL DE CYCLE DE VIE (Studio Live)
--  Migration idempotente.
--
--  Ajoute la colonne de suivi des rappels avant expiration. L'envoi effectif
--  est fait par l'Edge Function `studio-relance` (Resend), déclenchée chaque
--  matin par un planificateur externe (cron-job.org) ou pg_cron.
-- ============================================================================

alter table public.studio_subscriptions
  add column if not exists dernier_rappel text;

comment on column public.studio_subscriptions.dernier_rappel is
  'Dernier rappel envoyé avant expiration : J3 (3 jours) ou J1 (1 jour). null = aucun.';

-- Optionnel : planification automatique si pg_cron est activé sur le projet.
-- Sinon, planifier un GET/POST quotidien vers /functions/v1/studio-relance
-- depuis cron-job.org (recommandé, gratuit).

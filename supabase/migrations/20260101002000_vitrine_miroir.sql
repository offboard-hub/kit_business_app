-- ============================================================================
--  e-booklive — VITRINE MIROIR (Studio Live)
--  Migration idempotente.
--
--  La Vitrine Miroir est une liste de cartes produits/offres affichées à côté
--  du direct, chacune pointant vers un lien externe (boutique, réservation,
--  paiement) avec un compteur de clics simple.
--
--  Stockée en jsonb sur la session live : aucune table supplémentaire, aucune
--  écriture client (la régie passe par studio_live_sessions, RLS propriétaire).
-- ============================================================================

alter table public.studio_live_sessions
  add column if not exists vitrine jsonb not null default '[]'::jsonb;

comment on column public.studio_live_sessions.vitrine is
  'Vitrine Miroir : liste de cartes [{titre, prix, image, lien, clics}].';

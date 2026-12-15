-- ============================================================================
--  e-booklive — CORRECTIF GÉNÉRATION KIT (colonnes NOT NULL sans défaut)
--  `use_credits` insère une ligne kits avant la rédaction ; les colonnes
--  livre_html / prompts_html / sheet_url doivent accepter une valeur vide.
-- ============================================================================

alter table public.kits alter column livre_html set default '';
alter table public.kits alter column prompts_html set default '';
alter table public.kits alter column sheet_url set default '';

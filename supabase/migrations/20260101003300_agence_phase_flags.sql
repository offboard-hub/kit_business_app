-- ============================================================================
--  16/12/2026 — Feature flags 2 phases (Studio Agence)
--  Phase 1 ouverte : chatbot_site, cerveau_entreprise, prospection_b2b
--  Phase 2 masquée (1-2 semaines) : instagram_dm, whatsapp
--  Les agents Meta restent câblés côté serveur ; seuls l'affichage et
--  l'onboarding/paiement sont bloqués tant que is_active = false.
-- ============================================================================

alter table public.agence_catalog
  add column if not exists is_active boolean not null default false,
  add column if not exists phase smallint not null default 1,
  add column if not exists activation_note text;

update public.agence_catalog
set is_active = (agent_key in ('chatbot_site', 'cerveau_entreprise', 'prospection_b2b')),
    phase = case when agent_key in ('chatbot_site', 'cerveau_entreprise', 'prospection_b2b') then 1 else 2 end,
    activation_note = case
      when agent_key in ('chatbot_site', 'cerveau_entreprise', 'prospection_b2b') then null
      else 'Bientôt disponible — activation sous 7 jours (validation Meta en cours)'
    end;

-- Le catalogue reste lisible publiquement (pour afficher les cartes « bientôt »),
-- mais les Edge Functions et le frontend n'autorisent l'onboarding que sur is_active = true.
update public.agence_plans
set features = array[
  'Les 3 agents ouverts aujourd''hui (site, RAG, prospection B2B)',
  'Instagram & WhatsApp activés dès validation Meta (sous 7 jours)',
  'Tous les canaux disponibles',
  '6 000 conversations / mois',
  'Base RAG étendue',
  'Multi-clients / multi-équipes',
  'Accompagnement mensuel',
  'Support dédié'
]
where code = 'agence';

update public.agence_plans
set features = array[
  '3 agents IA au choix parmi les agents ouverts',
  '3 canaux connectés',
  '2 000 conversations / mois',
  'Base RAG : 100 documents',
  'CRM leads et statistiques',
  'Relances automatiques',
  'Support prioritaire'
]
where code = 'pro';

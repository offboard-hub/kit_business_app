import 'dart:async';

import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/theme.dart';
import '../widgets/app_header.dart';
import '../widgets/site_assistant_chat.dart';

/// ============================================================================
///  AGENTS IA POUR LES CLIENTS
///  Quatre rôles accessibles depuis le site. Les réponses passent par Awa
///  (assistant Gemini de la plateforme), avec un prompt spécialisé.
/// ============================================================================
class AgentsIaPage extends StatelessWidget {
  const AgentsIaPage({super.key});

  static const List<_Agent> _agents = <_Agent>[
    _Agent(
      id: 'librairie',
      emoji: '📚',
      nom: 'Conseillère librairie',
      role: 'Choisir le bon livre',
      description: 'Décris ton objectif : apprendre l’anglais, préparer un entretien, progresser en carrière. Elle te guide vers Ebook Maroc ou Ebook Africa.',
      prompt: 'Tu es la Conseillère librairie d’e-booklive. Recommande le livre le plus adapté parmi Ebook Maroc et Ebook Africa selon l’objectif du client. Explique le prix, le format PDF et le paiement SasPay/YouCan Pay.',
      couleur: K.or,
    ),
    _Agent(
      id: 'carriere',
      emoji: '🧭',
      nom: 'Coach carrière',
      role: 'CV, lettre et entretien',
      description: 'Aide à structurer le parcours, préparer les questions d’entretien et choisir l’offre CV Africa (CV, CV + lettre, pack complet).',
      prompt: 'Tu es le Coach carrière d’e-booklive. Aide le client à préparer son CV, sa lettre de motivation et son entretien. Oriente-le vers CV Africa et les offres à 2 000, 3 000 ou 4 549 FCFA.',
      couleur: K.emeraude,
    ),
    _Agent(
      id: 'business',
      emoji: '💼',
      nom: 'Conseiller business',
      role: 'Choisir un kit',
      description: 'Comprend ton activité et ton pays, puis recommande le kit business adapté : prompts IA, livre stratégique ou Pack complet.',
      prompt: 'Tu es le Conseiller business d’e-booklive. Pose des questions sur l’activité, le pays et le besoin, puis recommande le kit adapté (Prompts, Livre, Pack) et explique le paiement local.',
      couleur: Color(0xFF93C5FD),
    ),
    _Agent(
      id: 'community',
      emoji: '📣',
      nom: 'Community manager',
      role: 'Posts et contenus',
      description: 'Prépare un post Instagram, Facebook ou TikTok pour promouvoir un livre, un CV ou un kit, avec un angle adapté à l’Afrique francophone.',
      prompt: 'Tu es le Community manager d’e-booklive. Rédige un post court et accrocheur pour Instagram, Facebook ou TikTok afin de promouvoir Ebook Maroc, Ebook Africa ou CV Africa.',
      couleur: Color(0xFFF9A8D4),
    ),
  ];

  Future<void> _lancer(BuildContext context, _Agent agent) async {
    unawaited(AssistantState.instance.envoyer(agent.prompt, agent: agent.id));
    if (!context.mounted) return;
    Navigator.pushNamed(context, '/assistant');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          bottom: false,
          child: SingleChildScrollView(
            child: Column(
              children: <Widget>[
                const AppHeader(),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1080),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 24, 20, 40),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          const Text(
                            'AGENTS IA · E-BOOKLIVE',
                            style: TextStyle(
                              color: K.or,
                              fontSize: 10,
                              fontWeight: FontWeight.w900,
                              letterSpacing: 1.8,
                            ),
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Quatre agents pour t’accompagner.',
                            style: TextStyle(
                              color: K.text,
                              fontSize: 34,
                              fontWeight: FontWeight.w900,
                              letterSpacing: -1,
                              height: 1.05,
                            ),
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'Choisis un agent, pose ta question : il te répond et t’oriente vers le bon livre, le bon CV ou le bon kit. Les réponses sont générées par IA.',
                            style: TextStyle(
                              color: K.muted,
                              fontSize: 13,
                              height: 1.55,
                            ),
                          ),
                          const SizedBox(height: 24),
                          LayoutBuilder(
                            builder: (context, contraintes) {
                              final colonnes = contraintes.maxWidth > 860
                                  ? 2
                                  : 1;
                              final largeur =
                                  (contraintes.maxWidth - (colonnes - 1) * 14) /
                                  colonnes;
                              return Wrap(
                                spacing: 14,
                                runSpacing: 14,
                                children: _agents
                                    .map(
                                      (agent) => SizedBox(
                                        width: largeur,
                                        child: _CarteAgent(
                                          agent: agent,
                                          onTap: () => _lancer(context, agent),
                                        ),
                                      ),
                                    )
                                    .toList(),
                              );
                            },
                          ),
                          const SizedBox(height: 22),
                          Container(
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: K.surface.withValues(alpha: 0.55),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: K.border),
                            ),
                            child: Row(
                              children: <Widget>[
                                const Icon(
                                  Icons.lock_outline_rounded,
                                  color: K.orSoft,
                                  size: 20,
                                ),
                                const SizedBox(width: 10),
                                const Expanded(
                                  child: Text(
                                    'Les agents sont des assistants IA. Ils ne remplacent pas un professionnel et ne traitent pas de paiement directement.',
                                    style: TextStyle(
                                      color: K.muted,
                                      fontSize: 11,
                                      height: 1.5,
                                    ),
                                  ),
                                ),
                                TextButton(
                                  onPressed: () => Navigator.pushNamed(
                                    context,
                                    '/ebook-africa/cv',
                                  ),
                                  child: const Text('CV Africa →'),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      floatingActionButton: const SiteAssistantChat(),
    );
  }
}

class _CarteAgent extends StatelessWidget {
  const _CarteAgent({required this.agent, required this.onTap});

  final _Agent agent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: K.surface.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: agent.couleur.withValues(alpha: 0.28)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Text(agent.emoji, style: const TextStyle(fontSize: 26)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          agent.nom,
                          style: const TextStyle(
                            color: K.text,
                            fontSize: 15,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        Text(
                          agent.role,
                          style: TextStyle(
                            color: agent.couleur,
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                agent.description,
                style: const TextStyle(
                  color: K.muted,
                  fontSize: 11,
                  height: 1.55,
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: <Widget>[
                  Text(
                    'Parler à cet agent',
                    style: TextStyle(
                      color: agent.couleur,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(width: 5),
                  Icon(
                    Icons.arrow_forward_rounded,
                    color: agent.couleur,
                    size: 15,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Agent {
  const _Agent({
    required this.id,
    required this.emoji,
    required this.nom,
    required this.role,
    required this.description,
    required this.prompt,
    required this.couleur,
  });

  final String id;
  final String emoji;
  final String nom;
  final String role;
  final String description;
  final String prompt;
  final Color couleur;
}

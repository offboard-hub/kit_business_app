import 'dart:async';

import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/theme.dart';
import '../widgets/app_header.dart';
import '../widgets/vitrine_photo.dart';

/// ============================================================================
///  AGENTS IA — une seule Awa, cinq modes.
///  La conversation est conservée quand on change de mode.
/// ============================================================================
class AgentsIaPage extends StatelessWidget {
  const AgentsIaPage({super.key});

  static const List<_ModeAwa> _modes = <_ModeAwa>[
    _ModeAwa(
      id: 'librairie',
      emoji: '📚',
      nom: 'Conseillère',
      objectif: 'Choisir un livre ou une librairie',
      description: 'Awa t’aide à choisir entre Ebook Maroc, Ebook Africa et les autres ressources selon ton objectif.',
      message: 'Tu es Awa. Maintenant tu parles comme Conseillère. Tu gardes toute la conversation d’avant. Tu changes juste ton ton et ton objectif : recommander le bon livre ou la bonne librairie, sans inventer de produit.',
      couleur: K.orDeep,
    ),
    _ModeAwa(
      id: 'carriere',
      emoji: '🧭',
      nom: 'Coach',
      objectif: 'CV, lettre et entretien',
      description: 'Awa t’accompagne pour préparer ton CV, ta lettre et tes réponses d’entretien avec bienveillance.',
      message: 'Tu es Awa. Maintenant tu parles comme Coach carrière. Tu gardes toute la conversation d’avant. Tu changes juste ton ton et ton objectif : préparer le CV, la lettre et l’entretien avec des conseils concrets.',
      couleur: K.emeraudeDeep,
    ),
    _ModeAwa(
      id: 'carnet',
      emoji: '📝',
      nom: 'Carnet',
      objectif: 'Notes, idées et suivi',
      description: 'Awa t’aide à noter les idées, organiser les rendez-vous et suivre les prochaines actions.',
      message: 'Tu es Awa. Maintenant tu parles comme Carnet. Tu gardes toute la conversation d’avant. Tu changes juste ton ton et ton objectif : aider à noter, organiser et suivre les actions.',
      couleur: Color(0xFF1D4ED8),
    ),
    _ModeAwa(
      id: 'business',
      emoji: '💼',
      nom: 'Business',
      objectif: 'Kits et stratégie',
      description: 'Awa t’aide à choisir un kit business et à structurer ton activité selon ton pays.',
      message: 'Tu es Awa. Maintenant tu parles comme Business. Tu gardes toute la conversation d’avant. Tu changes juste ton ton et ton objectif : conseiller un kit business et structurer l’activité.',
      couleur: Color(0xFFB45309),
    ),
    _ModeAwa(
      id: 'community',
      emoji: '📣',
      nom: 'Community Manager',
      objectif: 'Posts et contenus',
      description: 'Awa t’aide à préparer des posts et des contenus pour Instagram, Facebook et TikTok.',
      message: 'Tu es Awa. Maintenant tu parles comme Community Manager. Tu gardes toute la conversation d’avant. Tu changes juste ton ton et ton objectif : préparer des posts et contenus pour les réseaux sociaux.',
      couleur: Color(0xFFBE185D),
    ),
  ];

  Future<void> _lancer(BuildContext context, _ModeAwa mode) async {
    unawaited(
      AssistantState.instance.envoyer(
        'Bonjour',
        agent: mode.id,
        silencieux: true,
      ),
    );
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
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 12, 20, 0),
                  child: VitrinePhoto(
                    image: 'assets/splash/vendeuse-boutique.webp',
                    badge: 'UNE SEULE AWA',
                    titre: 'Awa, cinq modes, une seule conversation.',
                    sousTitre: 'Elle garde tout ce que tu dis. Choisis un mode : elle change de ton et d’objectif, jamais d’identité.',
                    hauteur: 170,
                  ),
                ),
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
                            'Une seule Awa. Cinq modes.',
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
                            'Awa garde toute la conversation. Quand tu choisis un mode, elle change juste de ton et d’objectif. Elle reste toujours Awa.',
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
                                  ? 3
                                  : 1;
                              final largeur =
                                  (contraintes.maxWidth - (colonnes - 1) * 14) /
                                  colonnes;
                              return Wrap(
                                spacing: 14,
                                runSpacing: 14,
                                children: _modes
                                    .map(
                                      (mode) => SizedBox(
                                        width: largeur,
                                        child: _CarteMode(
                                          mode: mode,
                                          onTap: () => _lancer(context, mode),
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
                            child: const Row(
                              children: <Widget>[
                                Icon(
                                  Icons.lock_outline_rounded,
                                  color: K.orSoft,
                                  size: 20,
                                ),
                                SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Awa est une assistante IA. Elle t’accompagne mais ne remplace pas un professionnel et ne traite pas de paiement directement.',
                                    style: TextStyle(
                                      color: K.muted,
                                      fontSize: 11,
                                      height: 1.5,
                                    ),
                                  ),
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
    );
  }
}

class _CarteMode extends StatelessWidget {
  const _CarteMode({required this.mode, required this.onTap});

  final _ModeAwa mode;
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
            border: Border.all(color: mode.couleur.withValues(alpha: 0.28)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Text(mode.emoji, style: const TextStyle(fontSize: 26)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          mode.nom,
                          style: const TextStyle(
                            color: K.text,
                            fontSize: 15,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        Text(
                          mode.objectif,
                          style: TextStyle(
                            color: mode.couleur,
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
                mode.description,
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
                    'Parler à Awa',
                    style: TextStyle(
                      color: mode.couleur,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(width: 5),
                  Icon(
                    Icons.arrow_forward_rounded,
                    color: mode.couleur,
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

class _ModeAwa {
  const _ModeAwa({
    required this.id,
    required this.emoji,
    required this.nom,
    required this.objectif,
    required this.description,
    required this.message,
    required this.couleur,
  });

  final String id;
  final String emoji;
  final String nom;
  final String objectif;
  final String description;
  final String message;
  final Color couleur;
}

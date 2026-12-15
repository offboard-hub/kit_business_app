import 'package:flutter/material.dart';

import '../core/models.dart';
import '../core/theme.dart';

/// Bandeau « MODE LIVE » affiché quand l'administrateur a activé la remise
/// temporaire sur le Pack Complet.
class ModeLiveBanner extends StatelessWidget {
  const ModeLiveBanner({
    super.key,
    required this.etat,
    this.admin = false,
  });

  final EtatBoutiqueLive etat;
  final bool admin;

  @override
  Widget build(BuildContext context) {
    if (!etat.actifMaintenant) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: <Color>[Color(0xFF3B1414), Color(0xFF221C0D)],
        ),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: K.clay.withValues(alpha: 0.55)),
      ),
      child: Row(
        children: <Widget>[
          Container(
            width: 10,
            height: 10,
            decoration: const BoxDecoration(color: K.clay, shape: BoxShape.circle),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                const Text(
                  'MODE LIVE',
                  style: TextStyle(
                    color: K.or,
                    fontSize: 11,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 1.6,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  'Pack Complet ${etat.libelleRemise} · fin dans ${etat.compteARebours}',
                  style: const TextStyle(
                    color: Color(0xFFF7F1E5),
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
          if (admin)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
              decoration: BoxDecoration(
                color: K.emeraude.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(9),
                border: Border.all(color: K.emeraude.withValues(alpha: 0.4)),
              ),
              child: const Text(
                'DÉMO ADMIN',
                style: TextStyle(
                  color: K.emeraude,
                  fontSize: 8.5,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 0.6,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

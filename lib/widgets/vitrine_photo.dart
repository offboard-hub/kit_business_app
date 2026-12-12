import 'package:flutter/material.dart';

import '../core/theme.dart';

/// Vitrine éditoriale crème — photo + texte sombre, utilisée pour habiller
/// l'intérieur des pages sans toucher aux prix ni aux textes métier.
class VitrinePhoto extends StatelessWidget {
  const VitrinePhoto({
    super.key,
    required this.image,
    required this.badge,
    required this.titre,
    required this.sousTitre,
    this.hauteur = 200,
    this.alignment = Alignment.center,
  });

  final String image;
  final String badge;
  final String titre;
  final String sousTitre;
  final double hauteur;
  final Alignment alignment;

  static const Color _creme = Color(0xFFF6F0E3);
  static const Color _encre = Color(0xFF1C2A3A);

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0.96, end: 1),
      duration: const Duration(milliseconds: 550),
      curve: Curves.easeOutCubic,
      builder: (context, valeur, child) => Opacity(
        opacity: valeur.clamp(0, 1),
        child: Transform.scale(scale: valeur, child: child),
      ),
      child: Container(
        height: hauteur,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: <Color>[Color(0xFFFFFBF0), Color(0xFFF1E7D2)],
          ),
          boxShadow: const <BoxShadow>[
            BoxShadow(
              color: Color(0x33000000),
              blurRadius: 26,
              offset: Offset(0, 12),
            ),
          ],
        ),
        child: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            Positioned.fill(
              child: Image.asset(
                image,
                fit: BoxFit.cover,
                alignment: alignment,
                errorBuilder: (context, error, stack) =>
                    Container(color: _creme),
              ),
            ),
            const Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.centerLeft,
                    end: Alignment.centerRight,
                    colors: <Color>[
                      Color(0xE6FFFBF0),
                      Color(0x00FFFBF0),
                      Color(0x99FFFBF0),
                    ],
                  ),
                ),
              ),
            ),
            Positioned(
              left: 26,
              top: 24,
              right: 26,
              bottom: 24,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: K.emeraude.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: K.emeraude.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Text(
                      badge,
                      style: const TextStyle(
                        color: Color(0xFF0A6B4F),
                        fontSize: 9,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 1.3,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    titre,
                    style: const TextStyle(
                      color: _encre,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.6,
                      height: 1.1,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    sousTitre,
                    style: const TextStyle(
                      color: Color(0xFF55606C),
                      fontSize: 12,
                      height: 1.5,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

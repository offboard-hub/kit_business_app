import 'package:flutter/material.dart';

import '../core/theme.dart';
import 'app_header.dart';

/// Ouvre l'annonce « Studio Agence arrive bientôt » sans quitter la page.
Future<void> ouvrirStudioBientot(BuildContext context) async {
  await showDialog<void>(
    context: context,
    builder: (context) => Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 470),
        child: GlassCard(
          miseEnAvant: true,
          padding: const EdgeInsets.all(26),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 54,
                height: 54,
                decoration: BoxDecoration(
                  gradient: K.marque,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: const Icon(Icons.sensors_rounded, color: K.bg, size: 28),
              ),
              const SizedBox(height: 16),
              const Text(
                'Studio Agence momentanément fermé',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: K.text,
                  fontSize: 20,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.4,
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'La régie live est fermée pour le moment. '
                'Retrouvez vos livres, vos CV et vos kits business dans La Boutique.',
                textAlign: TextAlign.center,
                style: TextStyle(color: K.muted, fontSize: 12.5, height: 1.6),
              ),
              const SizedBox(height: 20),
              SizedBox(
                width: double.infinity,
                child: OrButton(
                  label: 'Aller à la Boutique',
                  icone: Icons.storefront_rounded,
                  onPressed: () {
                    Navigator.pop(context);
                    Navigator.pushNamed(context, '/boutique');
                  },
                ),
              ),
              const SizedBox(height: 4),
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text(
                  'Rester ici',
                  style: TextStyle(color: K.muted, fontSize: 12),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Page de repli pour les anciens liens directs vers /studio-agence.
class StudioBientotPage extends StatelessWidget {
  const StudioBientotPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          child: SingleChildScrollView(
            child: Column(
              children: <Widget>[
                const AppHeader(),
                Center(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 48, 20, 60),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 560),
                      child: GlassCard(
                        miseEnAvant: true,
                        padding: const EdgeInsets.all(30),
                        child: Column(
                          children: <Widget>[
                            const Icon(
                              Icons.sensors_rounded,
                              color: K.or,
                              size: 44,
                            ),
                            const SizedBox(height: 16),
                            const Text(
                              'Studio Agence momentanément fermé',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: K.text,
                                fontSize: 24,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.6,
                              ),
                            ),
                            const SizedBox(height: 10),
                            const Text(
                              'La salle live et la régie sont fermées pour le moment. '
                              'Choisissez votre livre, votre CV ou votre kit business dans La Boutique.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: K.muted,
                                fontSize: 13,
                                height: 1.65,
                              ),
                            ),
                            const SizedBox(height: 22),
                            SizedBox(
                              width: 280,
                              child: OrButton(
                                label: 'Aller à la Boutique',
                                icone: Icons.storefront_rounded,
                                onPressed: () => Navigator.pushReplacementNamed(
                                  context,
                                  '/boutique',
                                ),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextButton(
                              onPressed: () =>
                                  Navigator.pushReplacementNamed(context, '/'),
                              child: const Text(
                                'Retour à l’accueil',
                                style: TextStyle(color: K.muted, fontSize: 12),
                              ),
                            ),
                          ],
                        ),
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

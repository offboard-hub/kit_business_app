import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

/// Ouvre un lien externe (nouvel onglet sur le web).
Future<bool> ouvrirLien(String url) async {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.hasScheme) return false;
  // Les liens vendeur viennent de la fiche : on refuse javascript:, data:, etc.
  if (uri.scheme != 'https' && uri.scheme != 'http') return false;
  try {
    return await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    return false;
  }
}

/// Ouvre la page de paiement. Sur le web, on reste dans le MÊME onglet :
/// le `success_url` de la passerelle ramène alors automatiquement le client sur
/// son espace (pas de popup bloquée, pas de second onglet à retrouver).
Future<bool> ouvrirPaiement(String url) async {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.hasScheme) return false;
  if (uri.scheme != 'https' && uri.scheme != 'http') return false;
  try {
    return await launchUrl(
      uri,
      mode: LaunchMode.externalApplication,
      webOnlyWindowName: kIsWeb ? '_self' : null,
    );
  } catch (_) {
    return false;
  }
}

/// Ouvre un lien et prévient l'utilisateur en cas d'échec.
Future<void> ouvrirLienAvecRetour(BuildContext context, String url) async {
  final ouvert = await ouvrirLien(url);
  if (!ouvert && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Impossible d\'ouvrir ce lien. Copiez-le dans votre navigateur.',
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }
}

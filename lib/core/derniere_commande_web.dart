import 'package:web/web.dart' as web;

/// Version web : la commande en cours est mémorisée dans le localStorage.
class DerniereCommande {
  const DerniereCommande._();

  static const String _cle = 'ebooklive.commande';

  static String? lireSync() {
    try {
      final valeur = web.window.localStorage.getItem(_cle);
      return valeur == null || valeur.isEmpty ? null : valeur;
    } catch (_) {
      return null;
    }
  }

  static Future<void> ecrire(String orderId) async {
    try {
      web.window.localStorage.setItem(_cle, orderId);
    } catch (_) {
      // Navigation privée : la redirection restera possible via l'URL.
    }
  }

  static Future<void> effacer() async {
    try {
      web.window.localStorage.removeItem(_cle);
    } catch (_) {}
  }
}

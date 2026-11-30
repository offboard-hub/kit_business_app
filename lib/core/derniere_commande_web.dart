import 'package:web/web.dart' as web;

/// Version web : la commande en cours est mémorisée dans le localStorage,
/// avec un cache mémoire pour l'accès synchrone au démarrage.
class DerniereCommande {
  const DerniereCommande._();

  static const String _cle = 'ebooklive.commande';
  static const Duration _dureeValidite = Duration(minutes: 30);

  static Future<void> initialiser() async {
    // localStorage est synchrone sur le web : rien à précharger.
  }

  static String? lireSync() => _decoder(_lire());

  static Future<void> ecrire(String orderId) async {
    try {
      final valeur = '${DateTime.now().millisecondsSinceEpoch}|$orderId';
      web.window.localStorage.setItem(_cle, valeur);
    } catch (_) {}
  }

  static Future<void> effacer() async {
    try {
      web.window.localStorage.removeItem(_cle);
    } catch (_) {}
  }

  static String? _lire() {
    try {
      return web.window.localStorage.getItem(_cle);
    } catch (_) {
      return null;
    }
  }

  static String? _decoder(String? brut) {
    if (brut == null || brut.isEmpty) return null;
    final separateur = brut.indexOf('|');
    if (separateur < 0) return brut; // ancien format : identifiant seul
    final horodatage = int.tryParse(brut.substring(0, separateur));
    final orderId = brut.substring(separateur + 1).trim();
    if (orderId.isEmpty) return null;
    if (horodatage == null) return orderId;
    final age = DateTime.now().millisecondsSinceEpoch - horodatage;
    if (age < 0 || age > _dureeValidite.inMilliseconds) return null;
    return orderId;
  }
}

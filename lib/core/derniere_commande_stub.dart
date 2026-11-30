import 'package:shared_preferences/shared_preferences.dart';

/// Version mobile/native : la commande en cours est persistée dans
/// `shared_preferences` (survit à la mise en arrière-plan et au redémarrage de
/// l'application), avec un cache mémoire pour l'accès synchrone au démarrage.
class DerniereCommande {
  const DerniereCommande._();

  static const String _cle = 'ebooklive.commande';
  static const Duration _dureeValidite = Duration(minutes: 30);

  static String? _valeur;

  /// À appeler une fois avant `runApp` pour alimenter le cache synchrone.
  static Future<void> initialiser() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      _valeur = _decoder(prefs.getString(_cle));
    } catch (_) {
      _valeur = null;
    }
  }

  static String? lireSync() => _valeur;

  static Future<void> ecrire(String orderId) async {
    final valeur = '${DateTime.now().millisecondsSinceEpoch}|$orderId';
    _valeur = orderId;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_cle, valeur);
    } catch (_) {}
  }

  static Future<void> effacer() async {
    _valeur = null;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_cle);
    } catch (_) {}
  }

  /// Décode `timestamp|orderId`, ignore une valeur expirée (> 24 h).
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

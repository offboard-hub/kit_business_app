/// Version non-web : la commande est gardée en mémoire pendant la session.
class DerniereCommande {
  const DerniereCommande._();

  static String? _valeur;

  static String? lireSync() => _valeur;

  static Future<void> ecrire(String orderId) async {
    _valeur = orderId;
  }

  static Future<void> effacer() async {
    _valeur = null;
  }
}

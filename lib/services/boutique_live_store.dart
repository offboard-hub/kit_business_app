import 'package:flutter/foundation.dart';

import '../core/models.dart';
import 'api.dart';

/// État partagé du mode live de La Boutique (chargé au démarrage et à l'ouverture
/// de la boutique). Les pages écoutent [etat] pour afficher la remise.
class BoutiqueLiveStore {
  const BoutiqueLiveStore._();

  static final ValueNotifier<EtatBoutiqueLive> etat =
      ValueNotifier<EtatBoutiqueLive>(const EtatBoutiqueLive());

  static Future<void> charger() async {
    final frais = await ApiService.etatBoutiqueLive();
    etat.value = frais;
  }

  static void definir(EtatBoutiqueLive valeur) {
    etat.value = valeur;
  }
}

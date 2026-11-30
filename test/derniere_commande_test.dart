import 'package:flutter_test/flutter_test.dart';
import 'package:kit_business_app/core/derniere_commande.dart';

void main() {
  test('mémorise, relit et efface la dernière commande', () async {
    await DerniereCommande.effacer();
    expect(DerniereCommande.lireSync(), isNull);

    await DerniereCommande.ecrire('11111111-1111-4111-8111-111111111111');
    expect(
      DerniereCommande.lireSync(),
      '11111111-1111-4111-8111-111111111111',
    );

    await DerniereCommande.effacer();
    expect(DerniereCommande.lireSync(), isNull);
  });
}

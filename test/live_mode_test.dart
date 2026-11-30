import 'package:flutter_test/flutter_test.dart';
import 'package:kit_business_app/core/models.dart';

void main() {
  group('Mode live boutique', () {
    test('inactif : aucun prix ne change', () {
      const etat = EtatBoutiqueLive();
      expect(etat.actifMaintenant, isFalse);
      expect(etat.prixEffectif(7000, apiType: 'pack'), 7000);
      expect(etat.prixEffectif(5000, apiType: 'livre'), 5000);
    });

    test('actif : remise uniquement sur le Pack Complet', () {
      final etat = EtatBoutiqueLive(
        actif: true,
        remisePct: 10,
        endsAt: DateTime.now().add(const Duration(hours: 2)),
      );
      expect(etat.actifMaintenant, isTrue);
      expect(etat.prixEffectif(7000, apiType: 'pack'), 6300);
      expect(etat.prixEffectif(5000, apiType: 'livre'), 5000);
      expect(etat.prixEffectif(3000, apiType: 'prompt'), 3000);
      expect(etat.libelleRemise, '−10 %');
    });

    test('remise 5 % : Pack à 6 650 FCFA', () {
      final etat = EtatBoutiqueLive(
        actif: true,
        remisePct: 5,
        endsAt: DateTime.now().add(const Duration(hours: 3)),
      );
      expect(etat.prixEffectif(7000, apiType: 'pack'), 6650);
    });

    test('expiré : le mode live est considéré inactif', () {
      final etat = EtatBoutiqueLive(
        actif: true,
        remisePct: 10,
        endsAt: DateTime.now().subtract(const Duration(minutes: 1)),
      );
      expect(etat.actifMaintenant, isFalse);
      expect(etat.prixEffectif(7000, apiType: 'pack'), 7000);
    });

    test('fromJson lit l\'état public', () {
      final etat = EtatBoutiqueLive.fromJson(<String, dynamic>{
        'actif': true,
        'remise_pct': 8,
        'ends_at': DateTime.now().add(const Duration(hours: 2)).toIso8601String(),
      });
      expect(etat.actifMaintenant, isTrue);
      expect(etat.remisePct, 8);
      expect(etat.prixEffectif(7000, apiType: 'pack'), 6440);
    });

    test('fromJson inactif ignore une remise périmée', () {
      final etat = EtatBoutiqueLive.fromJson(<String, dynamic>{
        'actif': false,
        'remise_pct': 10,
        'ends_at': null,
      });
      expect(etat.actifMaintenant, isFalse);
      expect(etat.remisePct, 0);
    });
  });

  group('CheckoutCree démo admin', () {
    test('lit le drapeau demo', () {
      final checkout = CheckoutCree.fromJson(<String, dynamic>{
        'order_id': 'abc',
        'montant': 0,
        'devise': 'XOF',
        'provider': 'admin',
        'demo': true,
        'book': true,
      });
      expect(checkout.demo, isTrue);
      expect(checkout.fournisseur, Fournisseur.sasPay);
    });

    test('demo vaut false par défaut', () {
      final checkout = CheckoutCree.fromJson(<String, dynamic>{
        'order_id': 'abc',
        'montant': 100,
        'devise': 'XOF',
      });
      expect(checkout.demo, isFalse);
    });
  });
}

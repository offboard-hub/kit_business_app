import 'package:flutter_test/flutter_test.dart';
import 'package:kit_business_app/core/config.dart';
import 'package:kit_business_app/core/countries.dart';
import 'package:kit_business_app/core/models.dart';
import 'package:kit_business_app/core/pricing.dart';

void main() {
  group('Référentiel des pays', () {
    test('contient tous les pays du monde et des codes uniques', () {
      expect(paysMonde.length, greaterThanOrEqualTo(200));
      final codes = paysMonde.map((p) => p.code).toSet();
      expect(codes.length, paysMonde.length);
    });

    test('les 23 pays SasPay sont exactement ceux du contrat', () {
      final codes = paysSasPay.map((p) => p.code).toSet();
      expect(codes, <String>{
        'ML', 'SN', 'CI', 'BF', 'BJ', 'TG', 'NE',
        'CM', 'GA', 'CG',
        'CD', 'GN', 'NG', 'GH', 'SL', 'KE', 'UG', 'TZ', 'RW', 'MW', 'MZ', 'ZM', 'IN',
      });
      expect(codes.length, 23);
    });

    test('les pays SasPay facturent dans leur devise locale', () {
      expect(paysParCode('NG').devise, 'NGN');
      expect(paysParCode('KE').devise, 'KES');
      expect(paysParCode('CD').devise, 'CDF');
      expect(paysParCode('IN').devise, 'INR');
      expect(paysParCode('SN').viaSasPay, isTrue);
    });

    test('SasPay pour les 23 pays, YouCan Pay ailleurs', () {
      // Pays SasPay : le tunnel propose bien SasPay.
      expect(Prix.fournisseur(paysParCode('CI')), Fournisseur.sasPay);
      expect(Prix.fournisseur(paysParCode('SN')), Fournisseur.sasPay);
      expect(Prix.fournisseur(paysParCode('CM')), Fournisseur.sasPay);
      // Maroc (pays par défaut) et reste du monde : YouCan Pay.
      expect(Prix.fournisseur(paysParCode('MA')), Fournisseur.youcan);
      expect(Prix.fournisseur(paysParCode('FR')), Fournisseur.youcan);
      expect(Prix.fournisseur(paysParCode('US')), Fournisseur.youcan);
      expect(paysParCode('CI').libelleRoute, 'SasPay · XOF');
      expect(paysParCode('MA').libelleRoute, 'YouCan Pay · MAD');
    });

    test('le reste du monde passe par YouCan Pay (MAD au Maroc, USD ailleurs)', () {
      expect(paysParCode('MA').viaSasPay, isFalse);
      expect(paysParCode('MA').deviseYoucan, 'MAD');
      expect(paysParCode('FR').deviseYoucan, 'USD');
      expect(paysParCode('US').deviseYoucan, 'USD');
      expect(paysParCode('AE').deviseYoucan, 'USD');
      // Paddle (phase 2, après validation) facture en USD.
      expect(paysParCode('MA').devisePaddle, 'USD');
    });

    test('la recherche ignore les accents et trouve par devise', () {
      expect(rechercherPays('ivoire').first.code, 'CI');
      expect(rechercherPays('curaçao').first.code, 'CW');
      expect(rechercherPays('NGN').any((p) => p.code == 'NG'), isTrue);
      expect(rechercherPays('+221').first.code, 'SN');
    });

    test('un code inconnu retombe sur le Maroc', () {
      expect(paysParCode('ZZ').code, 'MA');
      expect(paysParCode(null).code, 'MA');
    });
  });

  group('Conversion des prix', () {
    test('les kits conservent les tarifs FCFA', () {
      expect(Prix.montantKit(3000, paysParCode('SN')), 3000);
      expect(Prix.montantKit(3500, paysParCode('CM')), 3500);
      expect(Prix.montantKit(5000, paysParCode('CI')), 5000);
      expect(Prix.montantKit(9000, paysParCode('BF')), 9000);
      expect(Prix.formaterFcfa(9000), '9 000 FCFA');
    });

    test('conversion SasPay en devise locale', () {
      expect(Prix.montantKit(9000, paysParCode('NG')), 23000);
      expect(Prix.montantKit(9000, paysParCode('KE')), 1917.0);
      final devis = Prix.devisKit(9000, paysParCode('NG'));
      expect(devis.fournisseur.name, 'sasPay');
      expect(devis.principal, '23 000 ₦');
      expect(devis.indicatif, isNull);
    });

    test('YouCan Pay : MAD au Maroc, USD ailleurs + conversion locale indicative', () {
      final fr = Prix.devisKit(9000, paysParCode('FR'));
      expect(fr.devise, 'USD');
      expect(fr.montant, 14.85);
      expect(fr.principal, '14,85 \$');
      expect(fr.indicatif, '≈ 13,72 €');
      expect(fr.fournisseur.name, 'youcan');

      final ma = Prix.devisKit(9000, paysParCode('MA'));
      expect(ma.devise, 'MAD');
      expect(ma.montant, 147.6);
      expect(ma.principal, '147,60 DH');
      expect(ma.indicatif, isNull);
      expect(ma.fournisseur.name, 'youcan');

      final us = Prix.devisKit(9000, paysParCode('US'));
      expect(us.devise, 'USD');
      expect(us.montant, 14.85);
      expect(us.indicatif, isNull);
    });

    test('Studio Live = 10 USD / 99,39 MAD converti automatiquement', () {
      expect(Prix.studioUsd, 10);
      expect(Prix.montantStudio(paysParCode('US')), 10);
      expect(Prix.montantStudio(paysParCode('SN')), 6100);
      expect(Prix.montantStudio(paysParCode('NG')), 15500);

      final fr = Prix.devisStudio(paysParCode('FR'));
      expect(fr.devise, 'USD');
      expect(fr.montant, 10);
      expect(fr.principal, '10,00 \$');
      expect(fr.indicatif, '≈ 9,24 €');

      final ma = Prix.devisStudio(paysParCode('MA'));
      expect(ma.devise, 'MAD');
      expect(ma.montant, 99.39);
      expect(ma.principal, '99,39 DH');
      expect(ma.indicatif, isNull);
    });

    test('arrondis commerciaux et formatage', () {
      expect(Prix.formater(23000, 'NGN'), '23 000 ₦');
      expect(Prix.formater(13.72, 'EUR'), '13,72 €');
      expect(Prix.formater(10, 'USD'), '10,00 \$');
      expect(Prix.formater(6100, 'XOF'), '6 100 FCFA');
      expect(Prix.symbole('INR'), '₹');
    });

    test('les 7 secteurs + Autre métier sont proposés', () {
      expect(secteurs.length, 7);
      expect(secteurParCode('ecommerce')?.label, 'E-commerce & Mode');
      expect(secteurParCode('autre')?.label, 'Autre métier');
      expect(secteurParCode('inexistant'), isNull);
    });
  });

  group('Catalogue de La Boutique', () {
    test('le Site vitrine et le Sheet ne sont plus vendus', () {
      expect(kitsBoutique.length, 3);
      expect(kitsBoutique.any((offre) => offre.apiType == 'site'), isFalse);
      expect(kitsBoutique.any((offre) => offre.apiType == 'sheet'), isFalse);
    });

    test('le Pack Complet coûte 7 000 FCFA et contient livre + prompts', () {
      final pack = kitsBoutique.firstWhere((offre) => offre.apiType == 'pack');
      expect(pack.prix, 7000);
      expect(pack.titre, 'Pack Complet');
      expect(pack.description.toLowerCase(), contains('livre'));
      expect(pack.description.toLowerCase(), contains('prompts'));
    });

    test('les anciennes offres restent affichables pour les commandes passées', () {
      expect(offreParApiType('site').titre, 'Site vitrine');
      expect(offreParApiType('sheet').titre, 'Sheet de gestion');
    });
  });
}

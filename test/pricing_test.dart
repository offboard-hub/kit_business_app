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

    test('YouCan Pay : MAD au Maroc, EUR en zone euro, USD ailleurs', () {
      expect(paysParCode('MA').viaSasPay, isFalse);
      expect(Prix.deviseYoucanProduit(paysParCode('MA')), 'MAD');
      expect(Prix.deviseYoucanProduit(paysParCode('FR')), 'EUR');
      expect(Prix.deviseYoucanProduit(paysParCode('DE')), 'EUR');
      expect(Prix.deviseYoucanProduit(paysParCode('US')), 'USD');
      expect(Prix.deviseYoucanProduit(paysParCode('AE')), 'USD');
      expect(Prix.deviseYoucanProduit(paysParCode('GB')), 'USD');
      // Studio Live n'est pas concerné par les prix fixes : route historique.
      expect(paysParCode('MA').deviseYoucan, 'MAD');
      expect(paysParCode('FR').deviseYoucan, 'USD');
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

    test('kits — prix fixes MA / SN-CI / FR / US', () {
      const attendus = <(String, int, int, double)>[
        ('prompt', 3000, 49, 4.9),
        ('livre', 5000, 79, 7.9),
        ('pack', 7000, 119, 11.9),
      ];
      for (final (apiType, xof, mad, prixEurUsd) in attendus) {
        final ma = Prix.devisKit(xof, paysParCode('MA'), apiType: apiType);
        expect(ma.montant, mad);
        expect(ma.devise, 'MAD');
        expect(ma.principal, '$mad DH');
        expect(ma.indicatif, isNull);
        expect(ma.fournisseur.name, 'youcan');

        final sn = Prix.devisKit(xof, paysParCode('SN'), apiType: apiType);
        expect(sn.montant, xof);
        expect(sn.devise, 'XOF');
        expect(sn.principal, Prix.formaterFcfa(xof));
        expect(sn.fournisseur.name, 'sasPay');

        final ci = Prix.devisKit(xof, paysParCode('CI'), apiType: apiType);
        expect(ci.montant, xof);
        expect(ci.devise, 'XOF');

        final fr = Prix.devisKit(xof, paysParCode('FR'), apiType: apiType);
        expect(fr.montant, prixEurUsd);
        expect(fr.devise, 'EUR');
        expect(fr.principal, '${prixEurUsd.toStringAsFixed(2).replaceAll('.', ',')} €');
        expect(fr.indicatif, isNull);

        final us = Prix.devisKit(xof, paysParCode('US'), apiType: apiType);
        expect(us.montant, prixEurUsd);
        expect(us.devise, 'USD');
        expect(us.principal, '${prixEurUsd.toStringAsFixed(2).replaceAll('.', ',')} \$');
        expect(us.indicatif, isNull);
      }
    });

    test('Ebook Africa 48 h — 1 000 FCFA, 19 DH, 2,90 € / \$', () {
      final sn = Prix.devisEbookEntretien(paysParCode('SN'));
      expect(sn.montant, 1000);
      expect(sn.devise, 'XOF');
      expect(sn.principal, '1 000 FCFA');
      expect(sn.fournisseur.name, 'sasPay');

      final ci = Prix.devisEbookEntretien(paysParCode('CI'));
      expect(ci.montant, 1000);
      expect(ci.devise, 'XOF');

      final ma = Prix.devisEbookEntretien(paysParCode('MA'));
      expect(ma.montant, 19);
      expect(ma.devise, 'MAD');
      expect(ma.principal, '19 DH');

      final fr = Prix.devisEbookEntretien(paysParCode('FR'));
      expect(fr.montant, 2.9);
      expect(fr.devise, 'EUR');
      expect(fr.principal, '2,90 €');

      final us = Prix.devisEbookEntretien(paysParCode('US'));
      expect(us.montant, 2.9);
      expect(us.devise, 'USD');
      expect(us.principal, '2,90 \$');

      final gb = Prix.devisEbookEntretien(paysParCode('GB'));
      expect(gb.montant, 2.9);
      expect(gb.devise, 'USD');
      expect(gb.indicatif, '≈ 1,29 £');
    });

    test('Ebook Maroc — 39 DH, 3,90 € / \$, FCFA existant conservé', () {
      final ma = Prix.devisEbookMaroc(paysParCode('MA'));
      expect(ma.montant, 39);
      expect(ma.devise, 'MAD');
      expect(ma.principal, '39 DH');
      expect(ma.fournisseur.name, 'youcan');

      final fr = Prix.devisEbookMaroc(paysParCode('FR'));
      expect(fr.montant, 3.9);
      expect(fr.devise, 'EUR');
      expect(fr.principal, '3,90 €');

      final us = Prix.devisEbookMaroc(paysParCode('US'));
      expect(us.montant, 3.9);
      expect(us.devise, 'USD');
      expect(us.principal, '3,90 \$');

      // SasPay : affichage FCFA existant (conversion depuis 39 DH), tunnel YouCan.
      final sn = Prix.devisEbookMaroc(paysParCode('SN'));
      expect(sn.montant, 2378);
      expect(sn.devise, 'XOF');
      expect(sn.principal, '2 378 FCFA');
      expect(sn.fournisseur.name, 'youcan');

      final gb = Prix.devisEbookMaroc(paysParCode('GB'));
      expect(gb.montant, 3.9);
      expect(gb.devise, 'USD');
      expect(gb.indicatif, '≈ 3,07 £');
    });

    test('CV Africa — 39/59/89 DH, 3,90/5,90/8,90 € et \$, FCFA inchangé', () {
      const attendus = <(String, int, int, double)>[
        ('cv', 2000, 39, 3.9),
        ('cv_lettre', 3000, 59, 5.9),
        ('pack', 4549, 89, 8.9),
      ];
      for (final (offre, xof, mad, prixEurUsd) in attendus) {
        final sn = Prix.devisCv(offre, paysParCode('SN'));
        expect(sn.montant, xof);
        expect(sn.devise, 'XOF');
        expect(sn.principal, Prix.formaterFcfa(xof));
        expect(sn.fournisseur.name, 'sasPay');

        final ci = Prix.devisCv(offre, paysParCode('CI'));
        expect(ci.montant, xof);
        expect(ci.devise, 'XOF');

        final ma = Prix.devisCv(offre, paysParCode('MA'));
        expect(ma.montant, mad);
        expect(ma.devise, 'MAD');
        expect(ma.principal, '$mad DH');

        final fr = Prix.devisCv(offre, paysParCode('FR'));
        expect(fr.montant, prixEurUsd);
        expect(fr.devise, 'EUR');
        expect(fr.principal, '${prixEurUsd.toStringAsFixed(2).replaceAll('.', ',')} €');

        final us = Prix.devisCv(offre, paysParCode('US'));
        expect(us.montant, prixEurUsd);
        expect(us.devise, 'USD');
        expect(us.principal, '${prixEurUsd.toStringAsFixed(2).replaceAll('.', ',')} \$');
      }
    });

    test('mode live : remise Pack appliquée aux prix fixes, parité serveur', () {
      final pack5Ma = Prix.devisKit(
        7000,
        paysParCode('MA'),
        apiType: 'pack',
        remisePct: 5,
      );
      expect(pack5Ma.montant, 113);
      expect(pack5Ma.principal, '113 DH');

      final pack5Sn = Prix.devisKit(
        7000,
        paysParCode('SN'),
        apiType: 'pack',
        remisePct: 5,
      );
      expect(pack5Sn.montant, 6700); // arrondi commercial SasPay, comme le backend

      final pack5Fr = Prix.devisKit(
        7000,
        paysParCode('FR'),
        apiType: 'pack',
        remisePct: 5,
      );
      expect(pack5Fr.montant, 11.31);

      final pack10Ma = Prix.devisKit(
        7000,
        paysParCode('MA'),
        apiType: 'pack',
        remisePct: 10,
      );
      expect(pack10Ma.montant, 107);

      final pack10Us = Prix.devisKit(
        7000,
        paysParCode('US'),
        apiType: 'pack',
        remisePct: 10,
      );
      expect(pack10Us.montant, 10.71);

      // Les autres offres ne sont jamais remisées.
      final prompt = Prix.devisKit(
        3000,
        paysParCode('FR'),
        apiType: 'prompt',
        remisePct: 10,
      );
      expect(prompt.montant, 4.9);
    });

    test('YouCan Pay : indicatif local pour les devises hors EUR/USD', () {
      final fr = Prix.devisKit(3000, paysParCode('FR'), apiType: 'prompt');
      expect(fr.devise, 'EUR');
      expect(fr.montant, 4.9);
      expect(fr.principal, '4,90 €');
      expect(fr.indicatif, isNull); // zone euro : EUR == devise locale

      final gb = Prix.devisKit(3000, paysParCode('GB'), apiType: 'prompt');
      expect(gb.devise, 'USD');
      expect(gb.montant, 4.9);
      expect(gb.principal, '4,90 \$');
      expect(gb.indicatif, '≈ 3,87 £');
    });

    test('montants hors catalogue : conversion de compatibilité, MAD entier', () {
      final ma = Prix.devisKit(9000, paysParCode('MA'), apiType: 'inconnu');
      expect(ma.montant, 148);
      expect(ma.principal, '148 DH');

      final fr = Prix.devisKit(9000, paysParCode('FR'), apiType: 'inconnu');
      expect(fr.devise, 'EUR');
      expect(fr.montant, 13.72);

      final ng = Prix.devisKit(9000, paysParCode('NG'), apiType: 'inconnu');
      expect(ng.montant, 23000);
      expect(ng.principal, '23 000 ₦');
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
      // MAD : entier sans décimales pour les prix fixes, jamais « 39,00 DH ».
      expect(Prix.formater(39, 'MAD'), '39 DH');
      expect(Prix.formater(119, 'MAD'), '119 DH');
      expect(Prix.formater(4.9, 'EUR'), '4,90 €');
      expect(Prix.formater(11.9, 'USD'), '11,90 \$');
      // Studio Live (hors prix fixes) garde sa conversion historique à décimales.
      expect(Prix.formater(99.39, 'MAD'), '99,39 DH');
    });

    test('la table des prix fixes est complète et cohérente', () {
      expect(prixFixes.length, 8);
      expect(prixFixes[ProduitPrix.kitPrompts]!.mad, 49);
      expect(prixFixes[ProduitPrix.kitLivre]!.mad, 79);
      expect(prixFixes[ProduitPrix.kitPack]!.mad, 119);
      expect(prixFixes[ProduitPrix.ebookEntretien]!.mad, 19);
      expect(prixFixes[ProduitPrix.ebookMaroc]!.mad, 39);
      expect(prixFixes[ProduitPrix.cvSeul]!.mad, 39);
      expect(prixFixes[ProduitPrix.cvLettre]!.mad, 59);
      expect(prixFixes[ProduitPrix.cvPack]!.mad, 89);
      for (final fixe in prixFixes.values) {
        expect(fixe.mad, fixe.mad.round());
        expect(fixe.mad, greaterThan(0));
        expect(fixe.eur, fixe.usd);
      }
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

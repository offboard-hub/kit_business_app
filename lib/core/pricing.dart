import 'package:flutter/material.dart';

import 'config.dart';
import 'countries.dart';
import 'models.dart';

/// ============================================================================
///  CATALOGUE, SECTEURS ET CONVERSION MULTIDEVISE — e-booklive
///
///  Prix de référence :
///   • Kits métiers : FCFA (XOF), tarifs existants conservés.
///   • Studio Agence  : 10 USD (source de vérité), SasPay en devise locale,
///     YouCan Pay en MAD (Maroc) ou USD ailleurs.
///
///  Le montant réellement facturé est toujours recalculé par le serveur.
///  Ici, on affiche : prix local (SasPay) ou prix YouCan Pay + conversion indicative.
/// ============================================================================

/// Secteur proposé à l'étape 1 de La Boutique.
class Secteur {
  const Secteur({
    required this.code,
    required this.label,
    required this.description,
    required this.emoji,
    required this.icone,
  });

  final String code;
  final String label;
  final String description;
  final String emoji;
  final IconData icone;
}

const List<Secteur> secteurs = <Secteur>[
  Secteur(
    code: 'ecommerce',
    label: 'E-commerce & Mode',
    description: 'Vêtements, accessoires, cosmétiques, livraison à domicile.',
    emoji: '🛍️',
    icone: Icons.shopping_bag_rounded,
  ),
  Secteur(
    code: 'immobilier',
    label: 'Immobilier',
    description: 'Vente, location, promotion immobilière et gestion locative.',
    emoji: '🏠',
    icone: Icons.apartment_rounded,
  ),
  Secteur(
    code: 'restauration',
    label: 'Restauration',
    description: 'Restaurant, maquis, fast-food, traiteur et livraison.',
    emoji: '🍲',
    icone: Icons.restaurant_rounded,
  ),
  Secteur(
    code: 'beaute',
    label: 'Beauté & Bien-être',
    description: 'Salon, spa, coiffure, onglerie, soins et cosmétiques.',
    emoji: '💅',
    icone: Icons.spa_rounded,
  ),
  Secteur(
    code: 'createur_contenu',
    label: 'Créateur de contenu',
    description: 'Vidéos, TikTok, Instagram, YouTube, personal branding et offres digitales.',
    emoji: '🎬',
    icone: Icons.video_camera_front_rounded,
  ),
  Secteur(
    code: 'commercants',
    label: 'Commerçants',
    description: 'Boutique, marché, grossiste, détaillant et vente en ligne ou en présentiel.',
    emoji: '🏪',
    icone: Icons.storefront_rounded,
  ),
  Secteur(
    code: 'services_b2b',
    label: 'Services B2B',
    description: 'Agence, conseil, freelance, marketing et sous-traitance.',
    emoji: '💼',
    icone: Icons.business_center_rounded,
  ),
];

/// Secteur « Autre métier » : l'utilisateur écrit son activité.
const Secteur secteurAutre = Secteur(
  code: 'autre',
  label: 'Autre métier',
  description: 'Écrivez votre activité en quelques mots.',
  emoji: '✍️',
  icone: Icons.edit_note_rounded,
);

Secteur? secteurParCode(String? code) {
  if (code == null) return null;
  for (final secteur in <Secteur>[...secteurs, secteurAutre]) {
    if (secteur.code == code) return secteur;
  }
  return null;
}

/// Les 3 kits proposés dans La Boutique (tarifs FCFA existants).
const List<Offre> kitsBoutique = offres;

/// ============================================================================
///  PRIX FIXES PAR PRODUIT ET PAR DEVISE (prix psychologiques)
/// ============================================================================

/// Produits dont le prix est fixé par pays (hors Studio, hors offres retirées).
enum ProduitPrix {
  kitPrompts,
  kitLivre,
  kitPack,
  ebookEntretien,
  ebookMaroc,
  cvSeul,
  cvLettre,
  cvPack,
}

/// Prix fixes d'un produit : référence FCFA (SasPay) et prix psychologiques
/// pour YouCan Pay (MAD entier, EUR et USD à deux décimales).
class PrixFixe {
  const PrixFixe({
    required this.xof,
    required this.mad,
    required this.eur,
    required this.usd,
  });

  final int xof;
  final int mad;
  final double eur;
  final double usd;
}

/// Table unique des prix fixes — miroir de `PRIX_FIXES` dans
/// `supabase/functions/_shared/pricing.ts`.
///
/// Les montants FCFA restent inchangés pour les pays SasPay. Le Maroc paie en
/// MAD entier (49, 79, 119, 19, 39, 59, 89), la zone euro en EUR et le reste du
/// monde en USD avec le même nombre (4,90 / 7,90 / 11,90 / 2,90 / 3,90 / 5,90 /
/// 8,90).
const Map<ProduitPrix, PrixFixe> prixFixes = <ProduitPrix, PrixFixe>{
  ProduitPrix.kitPrompts: PrixFixe(xof: 3000, mad: 49, eur: 4.9, usd: 4.9),
  ProduitPrix.kitLivre: PrixFixe(xof: 5000, mad: 79, eur: 7.9, usd: 7.9),
  ProduitPrix.kitPack: PrixFixe(xof: 7000, mad: 119, eur: 11.9, usd: 11.9),
  ProduitPrix.ebookEntretien: PrixFixe(xof: 1000, mad: 19, eur: 2.9, usd: 2.9),
  ProduitPrix.ebookMaroc: PrixFixe(xof: 2378, mad: 39, eur: 3.9, usd: 3.9),
  ProduitPrix.cvSeul: PrixFixe(xof: 2000, mad: 39, eur: 3.9, usd: 3.9),
  ProduitPrix.cvLettre: PrixFixe(xof: 3000, mad: 59, eur: 5.9, usd: 5.9),
  ProduitPrix.cvPack: PrixFixe(xof: 4549, mad: 89, eur: 8.9, usd: 8.9),
};

/// Produit à prix fixe correspondant à un type de kit ('prompt', 'livre', 'pack').
ProduitPrix? produitPrixPourKit(String? apiType) => switch (apiType) {
  'prompt' => ProduitPrix.kitPrompts,
  'livre' => ProduitPrix.kitLivre,
  'pack' => ProduitPrix.kitPack,
  _ => null,
};

/// Produit à prix fixe déduit du montant FCFA de référence (hors mode live).
ProduitPrix? produitPrixPourKitXof(int prixXof) => switch (prixXof) {
  3000 => ProduitPrix.kitPrompts,
  5000 => ProduitPrix.kitLivre,
  7000 => ProduitPrix.kitPack,
  _ => null,
};

/// ============================================================================
///  CONVERSION & AFFICHAGE DES PRIX
/// ============================================================================
class Prix {
  const Prix._();

  /// Abonnement Studio Agence : 10 USD pour 30 jours.
  static const int studioUsd = 10;
  static const int studioJours = 30;

  /// Équivalent XOF de 10 USD au taux de référence (10 / 0,00165).
  static const int studioXof = 6061;

  /// Devise YouCan Pay historique (Studio Live) : MAD au Maroc, USD ailleurs.
  static String deviseYoucan(PaysMonde pays) => pays.deviseYoucan;

  /// Devise YouCan Pay des produits à prix fixes :
  /// MAD au Maroc, EUR dans la zone euro, USD pour le reste du monde.
  static String deviseYoucanProduit(PaysMonde pays) =>
      pays.deviseYoucanProduit;

  /// Devis d'un kit à prix fixe (Prompts, Livre, Pack).
  ///
  /// [prixXof] est le prix de référence FCFA. Le produit est identifié par
  /// [apiType] ('prompt', 'livre', 'pack') ou, à défaut, par le montant
  /// (3 000 / 5 000 / 7 000). [remisePct] n'est appliquée qu'au Pack Complet
  /// (mode live), en FCFA comme en MAD/EUR/USD.
  ///
  /// Les montants FCFA des pays SasPay restent inchangés ; le Maroc paie en
  /// MAD entier ; la zone euro en EUR ; le reste du monde en USD.
  static DevisPrix devisKit(
    int prixXof,
    PaysMonde pays, {
    String? apiType,
    int remisePct = 0,
  }) {
    final produit =
        produitPrixPourKit(apiType) ?? produitPrixPourKitXof(prixXof);
    if (produit == null) return _devisHorsCatalogue(prixXof, pays);
    return _devisFixe(produit, pays, remisePct: remisePct);
  }

  /// Montant d'un kit dans la devise réellement facturée.
  static num montantKit(
    int prixXof,
    PaysMonde pays, {
    String? apiType,
    int remisePct = 0,
  }) =>
      devisKit(prixXof, pays, apiType: apiType, remisePct: remisePct).montant;

  /// Devis d'un CV Africa. [offre] : 'cv', 'cv_lettre' ou 'pack'.
  static DevisPrix devisCv(String offre, PaysMonde pays) {
    final produit = switch (offre) {
      'cv_lettre' => ProduitPrix.cvLettre,
      'pack' => ProduitPrix.cvPack,
      _ => ProduitPrix.cvSeul,
    };
    return _devisFixe(produit, pays);
  }

  /// Devis du livre « Objectif Entretien 48 h » (Ebook Africa, 1 000 FCFA).
  static DevisPrix devisEbookEntretien(PaysMonde pays) =>
      _devisFixe(ProduitPrix.ebookEntretien, pays);

  /// Devis du livre « Apprendre l'anglais avec Darija » (Ebook Maroc, 39 DH).
  ///
  /// Le tunnel de paiement de ce livre reste YouCan Pay (39 MAD au Maroc).
  /// Pour les pays SasPay, l'affichage FCFA existant est conservé (conversion
  /// depuis 39 DH : 2 378 FCFA en XOF). Pour la zone euro, le prix fixe est
  /// 3,90 EUR ; pour le reste du monde non-SasPay, 3,90 USD.
  static DevisPrix devisEbookMaroc(PaysMonde pays) {
    final fixe = prixFixes[ProduitPrix.ebookMaroc]!;
    final tauxMad = tauxXof['MAD'] ?? 0.0164;
    if (pays.viaSasPay) {
      final xof = fixe.mad / tauxMad;
      final montant = (pays.devise == 'XOF' || pays.devise == 'XAF')
          ? xof.round()
          : arrondir(xof * pays.taux, pays.devise);
      return DevisPrix(
        montant: montant,
        devise: pays.devise,
        fournisseur: Fournisseur.youcan,
        libelleRoute: 'YouCan Pay',
      );
    }
    if (pays.code == 'MA') {
      return DevisPrix(
        montant: fixe.mad,
        devise: 'MAD',
        fournisseur: Fournisseur.youcan,
        libelleRoute: 'YouCan Pay',
      );
    }
    final devise = deviseYoucanProduit(pays);
    final montant = switch (devise) {
      'EUR' => fixe.eur,
      'USD' => fixe.usd,
      _ => fixe.mad,
    };
    final local = arrondir((fixe.mad / tauxMad) * pays.taux, pays.devise);
    return DevisPrix(
      montant: montant,
      devise: devise,
      fournisseur: Fournisseur.youcan,
      libelleRoute: 'YouCan Pay',
      montantIndicatif: devise == pays.devise ? null : local,
      deviseIndicative: devise == pays.devise ? null : pays.devise,
    );
  }

  /// Montant du Studio Agence dans la devise réellement facturée.
  static num montantStudio(PaysMonde pays) {
    if (pays.viaSasPay) {
      return arrondir(studioXof * pays.taux, pays.devise);
    }
    final devise = deviseYoucan(pays);
    final taux = tauxXof[devise] ?? 1;
    final tauxUsd = tauxXof['USD'] ?? 0.00165;
    return arrondir(studioUsd / tauxUsd * taux, devise);
  }

  /// Devis complet du Studio Agence (10 USD / 30 jours).
  static DevisPrix devisStudio(PaysMonde pays) {
    if (pays.viaSasPay) {
      return DevisPrix(
        montant: montantStudio(pays),
        devise: pays.devise,
        fournisseur: Fournisseur.sasPay,
        libelleRoute: 'SasPay',
      );
    }
    final devise = deviseYoucan(pays);
    final montant = montantStudio(pays);
    final tauxFacture = tauxXof[devise] ?? 1;
    final local = arrondir((montant / tauxFacture) * pays.taux, pays.devise);
    return DevisPrix(
      montant: montant,
      devise: devise,
      fournisseur: Fournisseur.youcan,
      libelleRoute: 'YouCan Pay',
      montantIndicatif: devise == pays.devise ? null : local,
      deviseIndicative: devise == pays.devise ? null : pays.devise,
    );
  }

  /// Devis d'un produit à prix fixe : FCFA inchangé pour SasPay, MAD entier
  /// au Maroc, EUR en zone euro, USD ailleurs. Seul le Pack Complet supporte
  /// une remise (mode live), appliquée à la devise facturée comme au FCFA.
  static DevisPrix _devisFixe(
    ProduitPrix produit,
    PaysMonde pays, {
    int remisePct = 0,
  }) {
    final fixe = prixFixes[produit]!;
    final remise = produit == ProduitPrix.kitPack
        ? remisePct.clamp(0, 100)
        : 0;
    final referenceXof = _xofRemise(fixe.xof, remise);

    if (pays.viaSasPay) {
      // FCFA inchangé. Les CV en XOF/XAF gardent le montant exact (4 549 FCFA) ;
      // les kits suivent `montantSasPay` (arrondi commercial, y compris remise
      // live du Pack : 6 650 → 6 700 FCFA), comme le backend.
      final cvExact = _estCv(produit) &&
          (pays.devise == 'XOF' || pays.devise == 'XAF');
      final montant = cvExact
          ? referenceXof
          : arrondir(referenceXof * pays.taux, pays.devise);
      return DevisPrix(
        montant: montant,
        devise: pays.devise,
        fournisseur: Fournisseur.sasPay,
        libelleRoute: 'SasPay',
      );
    }

    final devise = deviseYoucanProduit(pays);
    final montant = _remiseFixe(_montantFixe(fixe, devise), remise, devise);
    final local = arrondir(referenceXof * pays.taux, pays.devise);
    return DevisPrix(
      montant: montant,
      devise: devise,
      fournisseur: Fournisseur.youcan,
      libelleRoute: 'YouCan Pay',
      montantIndicatif: devise == pays.devise ? null : local,
      deviseIndicative: devise == pays.devise ? null : pays.devise,
    );
  }

  /// Montants historiques hors catalogue (ex. démo « Robe wax » 9 000 FCFA) :
  /// conversion de compatibilité, arrondie à l'entier en MAD.
  static DevisPrix _devisHorsCatalogue(int prixXof, PaysMonde pays) {
    if (pays.viaSasPay) {
      return DevisPrix(
        montant: arrondir(prixXof * pays.taux, pays.devise),
        devise: pays.devise,
        fournisseur: Fournisseur.sasPay,
        libelleRoute: 'SasPay',
      );
    }
    final devise = deviseYoucanProduit(pays);
    final brut = prixXof * (tauxXof[devise] ?? 1);
    final montant = devise == 'MAD' ? brut.round() : arrondir(brut.toDouble(), devise);
    final local = arrondir(prixXof * pays.taux, pays.devise);
    return DevisPrix(
      montant: montant,
      devise: devise,
      fournisseur: Fournisseur.youcan,
      libelleRoute: 'YouCan Pay',
      montantIndicatif: devise == pays.devise ? null : local,
      deviseIndicative: devise == pays.devise ? null : pays.devise,
    );
  }

  static bool _estCv(ProduitPrix produit) =>
      produit == ProduitPrix.cvSeul ||
      produit == ProduitPrix.cvLettre ||
      produit == ProduitPrix.cvPack;

  static num _montantFixe(PrixFixe fixe, String devise) => switch (devise) {
    'MAD' => fixe.mad,
    'EUR' => fixe.eur,
    'USD' => fixe.usd,
    _ => fixe.xof,
  };

  static int _xofRemise(int base, int remisePct) =>
      remisePct <= 0 ? base : (base * (100 - remisePct) / 100).round();

  /// Remise mode live sur un prix fixe (mêmes calculs que le backend :
  /// entier en MAD, centimes entiers en EUR/USD).
  static num _remiseFixe(num montant, int remisePct, String devise) {
    if (remisePct <= 0) return montant;
    if (devise == 'MAD' || devisesEntieres.contains(devise)) {
      return (montant * (100 - remisePct) / 100).round();
    }
    final centimes = (montant * 100).round();
    return (centimes * (100 - remisePct) / 100).round() / 100;
  }

  /// Arrondi commercial lisible.
  static num arrondir(double montant, String devise) {
    if (devisesEntieres.contains(devise)) {
      if (montant >= 10000) return (montant / 500).round() * 500;
      if (montant >= 1000) return (montant / 100).round() * 100;
      return montant.round();
    }
    return (montant * 100).round() / 100;
  }

  /// « 9 000 FCFA », « 13,72 € », « 10,00 $ », « 23 000 NGN », « 39 DH ».
  ///
  /// Le dirham est un prix entier : un montant MAD rond s'affiche sans
  /// décimales (« 39 DH », jamais « 39,00 DH »). Un montant MAD fractionnaire
  /// (Studio Live historique : 99,39 DH) garde ses deux décimales.
  static String formater(num montant, String devise) {
    final code = devise.toUpperCase();
    final madEntier = code == 'MAD' && montant == montant.round();
    final entier = devisesEntieres.contains(code) || madEntier;
    final valeur = entier ? montant.round().toString() : montant.toStringAsFixed(2);
    final morceaux = valeur.split('.');
    final groupe = _grouper(morceaux.first);
    final decimales = morceaux.length > 1 ? ',${morceaux.last}' : '';
    return '$groupe$decimales ${symbole(code)}';
  }

  static String formaterFcfa(num montant) => formater(montant, 'XOF');

  /// Version courte sans espace insécable, utile dans les boutons.
  static String formaterCompact(num montant, String devise) {
    return formater(montant, devise).replaceAll(' ', '\u202F');
  }

  static String symbole(String devise) => symbolesDevises[devise] ?? devise;

  static String _grouper(String chiffres) {
    final tampon = StringBuffer();
    for (var i = 0; i < chiffres.length; i++) {
      if (i > 0 && (chiffres.length - i) % 3 == 0) tampon.write(' ');
      tampon.write(chiffres[i]);
    }
    return tampon.toString();
  }

  /// Route de paiement du pays.
  static Fournisseur fournisseur(PaysMonde pays) =>
      pays.viaSasPay ? Fournisseur.sasPay : Fournisseur.youcan;

  static String libelleRoute(PaysMonde pays) => pays.sasPay
      ? 'SasPay · ${pays.devise}'
      : 'YouCan Pay · ${deviseYoucan(pays)}';

  /// Phrase rassurante affichée sous le bouton de paiement.
  static String explicationRoute(PaysMonde pays) {
    if (pays.viaSasPay) {
      return 'Paiement sécurisé SasPay, débité en ${pays.devise} '
          '(mobile money ou carte). Aucune donnée bancaire ne transite par nos serveurs.';
    }
    final devise = deviseYoucanProduit(pays);
    if (devise == 'MAD') {
      return 'Paiement sécurisé YouCan Pay en dirham (MAD), par carte bancaire. '
          'Aucune donnée bancaire ne transite par nos serveurs.';
    }
    final libelle = devise == 'EUR' ? 'en euro (EUR)' : 'en USD';
    if (devise == pays.devise) {
      return 'Paiement international sécurisé par carte via YouCan Pay, '
          '$libelle. Aucune donnée bancaire ne transite par nos serveurs.';
    }
    return 'Paiement international sécurisé par carte via YouCan Pay, $libelle. '
        'Le montant local (${pays.devise}) est donné à titre indicatif.';
  }
}

/// Prix calculé et prêt à afficher.
class DevisPrix {
  const DevisPrix({
    required this.montant,
    required this.devise,
    required this.fournisseur,
    required this.libelleRoute,
    this.montantIndicatif,
    this.deviseIndicative,
  });

  final num montant;
  final String devise;
  final Fournisseur fournisseur;
  final String libelleRoute;
  final num? montantIndicatif;
  final String? deviseIndicative;

  String get principal => Prix.formater(montant, devise);

  String? get indicatif {
    if (montantIndicatif == null || deviseIndicative == null) return null;
    return '≈ ${Prix.formater(montantIndicatif!, deviseIndicative!)}';
  }

  bool get estSasPay => fournisseur == Fournisseur.sasPay;
}

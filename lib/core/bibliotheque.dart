import 'package:flutter/material.dart';

/// ============================================================================
///  BIBLIOTHÈQUES E-BOOKLIVE
///  - Ebook Maroc   : librairie numérique pour le Maroc
///  - Ebook Africa  : librairie numérique pour l'Afrique francophone
///
///  Pour ajouter un livre :
///   1. Déposer la couverture dans `assets/bibliotheque/maroc/` ou
///      `assets/bibliotheque/afrique/` (format 2:3, JPG/PNG/WebP).
///   2. Renseigner le PDF via `pdfUrl` (stockage Supabase, Netlify ou lien).
///   3. Ajouter une entrée dans `livresMaroc` ou `livresAfrique` ci-dessous.
/// ============================================================================

enum BoutiqueEbook { maroc, afrique }

extension BoutiqueEbookX on BoutiqueEbook {
  String get route =>
      this == BoutiqueEbook.maroc ? '/ebook-maroc' : '/ebook-africa';

  String get nom =>
      this == BoutiqueEbook.maroc ? 'Ebook Maroc' : 'Ebook Africa';

  String get drapeau => this == BoutiqueEbook.maroc ? '🇲🇦' : '🌍';

  String get region =>
      this == BoutiqueEbook.maroc ? 'Maroc' : 'Afrique francophone';

  String get baseline => this == BoutiqueEbook.maroc
      ? 'La librairie numérique des entrepreneurs marocains.'
      : 'La librairie numérique de l’Afrique francophone.';

  String get description => this == BoutiqueEbook.maroc
      ? 'Des livres PDF en français, darija et arabe pour entreprendre, vendre et bâtir un projet solide au Maroc.'
      : 'Des livres PDF en français pour entreprendre, vendre et grandir partout en Afrique francophone.';

  Color get accent => this == BoutiqueEbook.maroc
      ? const Color(0xFFD6A84B)
      : const Color(0xFF34D399);

  String get assetDirectory => this == BoutiqueEbook.maroc
      ? 'assets/bibliotheque/maroc/'
      : 'assets/bibliotheque/afrique/';
}

class LivreEbook {
  const LivreEbook({
    required this.id,
    required this.titre,
    required this.auteur,
    required this.description,
    required this.couverture,
    required this.categorie,
    required this.prixAffiche,
    this.pages = 0,
    this.langue = 'Français',
    this.pdfUrl,
    this.nouveau = false,
    this.ratioCouverture = 2 / 3,
    this.prixFcfa,
    this.prixMad,
  });

  final String id;
  final String titre;
  final String auteur;
  final String description;

  /// Chemin d'un asset Flutter, ex. `assets/bibliotheque/maroc/mon-livre.jpg`.
  final String couverture;
  final String categorie;
  final String prixAffiche;
  final int pages;
  final String langue;

  /// Lien du PDF (Supabase Storage, Netlify, etc.).
  /// `null` = livre en préparation, le bouton affiche « Bientôt ».
  final String? pdfUrl;
  final bool nouveau;

  /// Ratio largeur / hauteur de la couverture (2/3 par défaut, 3/4 possible).
  final double ratioCouverture;

  /// Prix de référence en FCFA, utilisé pour la remise du mode live.
  final int? prixFcfa;

  /// Prix de référence en dirhams (livre Maroc) : 39 DH au Maroc,
  /// 3,90 EUR en zone euro et 3,90 USD ailleurs hors SasPay (prix fixes).
  final int? prixMad;
}

/// Catalogue Ebook Maroc.
const List<LivreEbook> livresMaroc = <LivreEbook>[
  LivreEbook(
    id: 'apprendre-anglais-daridja-arabe',
    titre: 'Apprendre l’anglais avec Darija',
    auteur: 'Fatima Zahra El-Mansour',
    description:
        'La méthode progressive A0 → A2 pour apprendre l’anglais avec les passerelles '
        'entre le français, la darija marocaine et l’arabe standard. 20 chapitres, '
        'dialogues authentiques, exercices corrigés et parcours de 30 jours.',
    couverture: 'assets/bibliotheque/maroc/apprendre-anglais-daridja.webp',
    categorie: 'Langues',
    prixAffiche: '39 DH',
    pages: 30,
    langue: 'Français · Darija · Arabe',
    pdfUrl: null,
    nouveau: true,
    ratioCouverture: 3 / 4,
    prixMad: 39,
  ),
];

/// Catalogue Ebook Africa.
const List<LivreEbook> livresAfrique = <LivreEbook>[
  LivreEbook(
    id: 'objectif-entretien-48h',
    titre: 'Objectif Entretien',
    auteur: 'e-booklive',
    description:
        'Le guide intensif des 48 heures pour décrocher le poste : plan d’action '
        'heure par heure, méthode STAR, réponses aux questions pièges, gestion du '
        'trac et préparation des questions à poser au recruteur.',
    couverture: 'assets/bibliotheque/afrique/objectif-entretien-48h.webp',
    categorie: 'Emploi',
    prixAffiche: '1 000 FCFA',
    pages: 6,
    langue: 'Français',
    pdfUrl: null,
    nouveau: true,
    ratioCouverture: 2 / 3,
    prixFcfa: 1000,
  ),
];

List<LivreEbook> livresPour(BoutiqueEbook boutique) =>
    boutique == BoutiqueEbook.maroc ? livresMaroc : livresAfrique;

List<String> categoriesPour(List<LivreEbook> livres) {
  final categories = <String>{};
  for (final livre in livres) {
    categories.add(livre.categorie);
  }
  final liste = categories.toList()..sort();
  return liste;
}

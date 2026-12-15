import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/app_state.dart';
import '../core/bibliotheque.dart';
import '../core/countries.dart';
import '../core/links.dart';
import '../core/models.dart';
import '../core/pricing.dart';
import '../core/theme.dart';
import '../services/api.dart';
import '../services/boutique_live_store.dart';
import '../widgets/app_header.dart';
import '../widgets/country_picker.dart';
import '../widgets/mode_live_banner.dart';
import '../widgets/vitrine_photo.dart';

/// ============================================================================
///  VITRINE D'UNE BIBLIOTHÈQUE NUMÉRIQUE
///  Ebook Maroc ou Ebook Africa — accès direct par URL, sans page d'accueil.
/// ============================================================================
class EbookBoutiquePage extends StatefulWidget {
  const EbookBoutiquePage({super.key, required this.boutique});

  final BoutiqueEbook boutique;

  @override
  State<EbookBoutiquePage> createState() => _EbookBoutiquePageState();
}

class _EbookBoutiquePageState extends State<EbookBoutiquePage> {
  final TextEditingController _recherche = TextEditingController();
  String _categorie = 'Tous';
  EtatBoutiqueLive _live = const EtatBoutiqueLive();
  bool _admin = false;

  @override
  void initState() {
    super.initState();
    _chargerLive();
    CountryStore.pays.addListener(_paysChange);
  }

  void _paysChange() {
    if (mounted) setState(() {});
  }

  Future<void> _chargerLive() async {
    try {
      await BoutiqueLiveStore.charger();
      final admin = await ApiService.estAdmin();
      if (!mounted) return;
      setState(() {
        _live = BoutiqueLiveStore.etat.value;
        _admin = admin;
      });
    } catch (_) {
      // Le mode live ne doit jamais bloquer l’affichage de la librairie.
    }
  }

  String get _prixCvAffiche {
    final pays = CountryStore.pays.value;
    final majoration = pays.sasPay ? 1.0 : 1.2;
    final montant = Prix.arrondir(2000 * pays.taux * majoration, pays.devise);
    return Prix.formater(montant, pays.devise);
  }

  String _prixAfficheLivre(LivreEbook livre) {
    final pays = CountryStore.pays.value;
    if (pays.code == 'MA' && livre.prixMad != null) {
      return Prix.formater(livre.prixMad!, 'MAD');
    }
    if (livre.prixMad != null) {
      final tauxMad = tauxXof['MAD'] ?? 0.0166;
      final xof = livre.prixMad! / tauxMad;
      final majoration = pays.sasPay ? 1.0 : 1.2;
      final montant = Prix.arrondir(xof * pays.taux * majoration, pays.devise);
      return Prix.formater(montant, pays.devise);
    }
    // La remise Mode Live est réservée au Pack Complet (La Boutique) :
    // les livres Ebook Africa gardent leur prix unique partout.
    final base = livre.prixFcfa;
    if (base == null) return livre.prixAffiche;
    final majoration = pays.sasPay ? 1.0 : 1.2;
    final montant = Prix.arrondir(base * pays.taux * majoration, pays.devise);
    return Prix.formater(montant, pays.devise);
  }

  @override
  void dispose() {
    CountryStore.pays.removeListener(_paysChange);
    _recherche.dispose();
    super.dispose();
  }

  BoutiqueEbook get _boutique => widget.boutique;
  List<LivreEbook> get _tous => livresPour(_boutique);

  List<LivreEbook> get _resultats {
    final requete = _recherche.text.trim().toLowerCase();
    return _tous.where((livre) {
      final dansCategorie =
          _categorie == 'Tous' || livre.categorie == _categorie;
      final dansRecherche =
          requete.isEmpty ||
          livre.titre.toLowerCase().contains(requete) ||
          livre.auteur.toLowerCase().contains(requete) ||
          livre.categorie.toLowerCase().contains(requete);
      return dansCategorie && dansRecherche;
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          bottom: false,
          child: SingleChildScrollView(
            child: Column(
              children: <Widget>[
                const AppHeader(),
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 12, 20, 0),
                  child: VitrinePhoto(
                    image: 'assets/splash/vendeuse-boutique.webp',
                    badge: 'LIBRAIRIES NUMÉRIQUES',
                    titre:
                        'Des livres avec des visages, pas seulement du texte.',
                    sousTitre: 'Ebook Maroc, Ebook Africa et CV Africa : des ressources pensées pour apprendre, préparer un entretien et avancer.',
                    hauteur: 190,
                  ),
                ),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1120),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 16, 20, 70),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          _hero(),
                          if (_live.actifMaintenant) ...<Widget>[
                            const SizedBox(height: 14),
                            ModeLiveBanner(etat: _live, admin: _admin),
                          ],
                          if (_boutique == BoutiqueEbook.afrique) ...<Widget>[
                            const SizedBox(height: 14),
                            _cvAfricaTeaser(),
                          ],
                          const SizedBox(height: 24),
                          _tous.isEmpty ? _etatVide() : _catalogue(),
                          const SizedBox(height: 34),
                          _autresBoutiques(),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _hero() {
    final accent = _boutique.accent;
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            accent.withValues(alpha: 0.18),
            const Color(0xFFFFFCF5),
            const Color(0xFFF1E7D2),
          ],
        ),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: accent.withValues(alpha: 0.28)),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: accent.withValues(alpha: 0.10),
            blurRadius: 36,
            offset: const Offset(0, 18),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(23),
        child: Stack(
          children: <Widget>[
            Positioned(
              right: -30,
              top: -28,
              child: Icon(
                Icons.auto_stories_rounded,
                size: 230,
                color: accent.withValues(alpha: 0.08),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 22, 22, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Text(
                        _boutique.drapeau,
                        style: const TextStyle(fontSize: 25),
                      ),
                      const SizedBox(width: 9),
                      Puce(
                        texte: 'LIBRAIRIE NUMÉRIQUE · PDF',
                        icone: Icons.menu_book_rounded,
                        couleur: accent,
                      ),
                      const Spacer(),
                      Text(
                        _boutique.region.toUpperCase(),
                        style: TextStyle(
                          color: accent,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 1.4,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  Text(
                    _boutique.nom,
                    style: const TextStyle(
                      color: K.text,
                      fontSize: 38,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -1.4,
                      height: 1.05,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    _boutique.baseline,
                    style: TextStyle(
                      color: accent,
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 660),
                    child: Text(
                      _boutique.description,
                      style: const TextStyle(
                        color: K.muted,
                        fontSize: 12.5,
                        height: 1.6,
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      Puce(
                        texte: 'Livres PDF',
                        icone: Icons.picture_as_pdf_rounded,
                      ),
                      Puce(
                        texte: 'Téléchargement immédiat',
                        icone: Icons.bolt_rounded,
                      ),
                      Puce(
                        texte: 'Paiement local',
                        icone: Icons.payments_rounded,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _etatVide() {
    final accent = _boutique.accent;
    final autre = _boutique == BoutiqueEbook.maroc
        ? BoutiqueEbook.afrique
        : BoutiqueEbook.maroc;
    return GlassCard(
      padding: const EdgeInsets.fromLTRB(22, 24, 22, 24),
      child: Column(
        children: <Widget>[
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: accent.withValues(alpha: 0.10),
              border: Border.all(color: accent.withValues(alpha: 0.34)),
            ),
            child: Icon(Icons.menu_book_rounded, color: accent, size: 30),
          ),
          const SizedBox(height: 16),
          const Text(
            'La bibliothèque se prépare',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: K.text,
              fontSize: 22,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            'Le premier livre de ${_boutique.nom} arrive très bientôt.\n'
            'Cette page est prête à accueillir toute votre collection de livres PDF.',
            textAlign: TextAlign.center,
            style: const TextStyle(
              color: K.muted,
              fontSize: 12.5,
              height: 1.65,
            ),
          ),
          const SizedBox(height: 20),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            alignment: WrapAlignment.center,
            children: <Widget>[
              SizedBox(
                width: 260,
                child: OrButton(
                  label: 'Découvrir la Boutique e-booklive',
                  icone: Icons.storefront_rounded,
                  onPressed: () => Navigator.pushNamed(context, '/boutique'),
                ),
              ),
              SizedBox(
                width: 220,
                child: OrButton(
                  label: 'Voir ${autre.nom}',
                  icone: Icons.auto_stories_rounded,
                  plein: false,
                  onPressed: () => Navigator.pushNamed(context, autre.route),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: K.surface.withValues(alpha: 0.45),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: K.border),
            ),
            child: const Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(Icons.auto_awesome_rounded, color: K.or, size: 14),
                SizedBox(width: 7),
                Flexible(
                  child: Text(
                    'Chaque nouveau livre sera présenté ici avec sa couverture, sa catégorie et son lien PDF.',
                    style: TextStyle(
                      color: K.faint,
                      fontSize: 10.5,
                      height: 1.4,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _cvAfricaTeaser() {
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            Color(0xFFFFFCF5),
            Color(0xFFF3EBDD),
            Color(0xFFEAF3EE),
          ],
        ),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: K.emeraude.withValues(alpha: 0.28)),
      ),
      padding: const EdgeInsets.all(16),
      child: LayoutBuilder(
        builder: (context, contraintes) {
          final mobile = contraintes.maxWidth < 580;
          final contenu = Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Puce(
                    texte: 'CV AFRICA',
                    icone: Icons.auto_awesome_rounded,
                    couleur: K.emeraude,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    _prixCvAffiche,
                    style: const TextStyle(
                      color: K.orSoft,
                      fontSize: 12,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 9),
              const Text(
                'Ton CV professionnel, prêt en 2 minutes.',
                style: TextStyle(
                  color: K.text,
                  fontSize: 19,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.5,
                ),
              ),
              const SizedBox(height: 4),
              const Text(
                'Formulaire guidé, rédaction IA, PDF envoyé par email via Resend.',
                style: TextStyle(color: K.muted, fontSize: 11, height: 1.45),
              ),
            ],
          );
          final bouton = SizedBox(
            width: mobile ? double.infinity : 230,
            child: OrButton(
              label: 'Créer mon CV',
              icone: Icons.description_rounded,
              hauteur: 44,
              onPressed: () => Navigator.pushNamed(context, '/ebook-africa/cv'),
            ),
          );
          if (mobile) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[contenu, const SizedBox(height: 12), bouton],
            );
          }
          return Row(
            children: <Widget>[
              Expanded(child: contenu),
              const SizedBox(width: 14),
              bouton,
            ],
          );
        },
      ),
    );
  }

  Widget _catalogue() {
    if (_tous.length == 1) return _etagereALaUne(_tous.first);
    final categories = <String>['Tous', ...categoriesPour(_tous)];
    final livres = _resultats;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Row(
          children: <Widget>[
            const Text(
              'Tous les livres',
              style: TextStyle(
                color: K.text,
                fontSize: 20,
                fontWeight: FontWeight.w900,
                letterSpacing: -0.5,
              ),
            ),
            const SizedBox(width: 8),
            Puce(
              texte: '${_tous.length} ouvrages',
              icone: Icons.library_books_rounded,
            ),
          ],
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _recherche,
          onChanged: (_) => setState(() {}),
          style: const TextStyle(color: K.text, fontSize: 12.5),
          decoration: InputDecoration(
            hintText: 'Rechercher un livre, un auteur, une catégorie…',
            prefixIcon: const Icon(
              Icons.search_rounded,
              color: K.muted,
              size: 19,
            ),
            suffixIcon: _recherche.text.isEmpty
                ? null
                : IconButton(
                    onPressed: () {
                      _recherche.clear();
                      setState(() {});
                    },
                    icon: const Icon(
                      Icons.close_rounded,
                      color: K.muted,
                      size: 17,
                    ),
                  ),
          ),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 7,
          runSpacing: 7,
          children: <Widget>[
            for (final categorie in categories)
              ChoiceChip(
                label: Text(categorie),
                selected: _categorie == categorie,
                onSelected: (_) => setState(() => _categorie = categorie),
                selectedColor: K.or.withValues(alpha: 0.16),
                backgroundColor: K.surface.withValues(alpha: 0.45),
                side: BorderSide(
                  color: _categorie == categorie
                      ? K.or.withValues(alpha: 0.6)
                      : K.border,
                ),
                labelStyle: TextStyle(
                  color: _categorie == categorie ? K.orSoft : K.muted,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                ),
                showCheckmark: false,
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (livres.isEmpty)
          GlassCard(
            padding: const EdgeInsets.all(22),
            child: const Center(
              child: Text(
                'Aucun livre ne correspond à cette recherche.',
                style: TextStyle(color: K.muted, fontSize: 12.5),
              ),
            ),
          )
        else
          LayoutBuilder(
            builder: (context, contraintes) {
              const largeurCarte = 205.0;
              const espace = 14.0;
              final colonnes = (contraintes.maxWidth / (largeurCarte + espace))
                  .floor()
                  .clamp(1, 5);
              final largeur =
                  (contraintes.maxWidth - (colonnes - 1) * espace) / colonnes;
              return Wrap(
                spacing: espace,
                runSpacing: 18,
                children: <Widget>[
                  for (final livre in livres)
                    SizedBox(
                      width: largeur,
                      child: _CarteLivre(
                        livre: livre,
                        prixAffiche: _prixAfficheLivre(livre),
                        onTap: () => _ouvrirLivre(livre),
                      ),
                    ),
                ],
              );
            },
          ),
      ],
    );
  }

  Widget _autresBoutiques() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        const Text(
          'Toutes nos librairies',
          style: TextStyle(
            color: K.text,
            fontSize: 18,
            fontWeight: FontWeight.w900,
            letterSpacing: -0.4,
          ),
        ),
        const SizedBox(height: 5),
        const Text(
          'Trois univers, une même envie de transmettre.',
          style: TextStyle(color: K.muted, fontSize: 12),
        ),
        const SizedBox(height: 14),
        LayoutBuilder(
          builder: (context, contraintes) {
            final largeur = contraintes.maxWidth > 780
                ? (contraintes.maxWidth - 24) / 3
                : contraintes.maxWidth;
            return Wrap(
              spacing: 12,
              runSpacing: 10,
              children: <Widget>[
                for (final boutique in BoutiqueEbook.values)
                  SizedBox(
                    width: largeur,
                    child: _LienBoutique(
                      boutique: boutique,
                      actuelle: boutique == _boutique,
                      onTap: () {
                        if (boutique == _boutique) return;
                        Navigator.pushNamed(context, boutique.route);
                      },
                    ),
                  ),
                SizedBox(
                  width: largeur,
                  child: _LienBoutique(
                    boutique: null,
                    actuelle: false,
                    onTap: () => Navigator.pushNamed(context, '/boutique'),
                  ),
                ),
              ],
            );
          },
        ),
        const SizedBox(height: 14),
        const Row(
          children: <Widget>[
            Icon(Icons.mail_outline_rounded, color: K.or, size: 14),
            SizedBox(width: 6),
            Expanded(
              child: Text(
                'Support & livraison : bonjour@e-booklive.offboard-hub.com',
                style: TextStyle(color: K.muted, fontSize: 10.5),
              ),
            ),
          ],
        ),
        const SizedBox(height: 3),
        Text(
          'Emails envoyés via Resend',
          style: TextStyle(
            color: K.faint.withValues(alpha: 0.9),
            fontSize: 9.5,
          ),
        ),
      ],
    );
  }

  Widget _etagereALaUne(LivreEbook livre) {
    final accent = _boutique.accent;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Row(
          children: <Widget>[
            Container(
              width: 4,
              height: 18,
              decoration: BoxDecoration(
                color: accent,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(width: 8),
            const Text(
              'À LA UNE SUR L’ÉTAGÈRE',
              style: TextStyle(
                color: K.or,
                fontSize: 10,
                fontWeight: FontWeight.w900,
                letterSpacing: 1.5,
              ),
            ),
            const Spacer(),
            Puce(
              texte: 'Livre PDF',
              icone: Icons.picture_as_pdf_rounded,
              couleur: accent,
            ),
          ],
        ),
        const SizedBox(height: 12),
        Container(
          width: double.infinity,
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: <Color>[
                Color(0xFF2A1B12),
                Color(0xFFFFFCF5),
                Color(0xFFF1E7D2),
              ],
            ),
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: accent.withValues(alpha: 0.26)),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.34),
                blurRadius: 24,
                offset: const Offset(0, 14),
              ),
            ],
          ),
          child: LayoutBuilder(
            builder: (context, contraintes) {
              final mobile = contraintes.maxWidth < 680;
              final couverture = GestureDetector(
                onTap: () => _ouvrirLivre(livre),
                child: Hero(
                  tag: 'livre-${livre.id}',
                  child: Material(
                    color: Colors.transparent,
                    child: Container(
                      width: mobile ? 166 : 210,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(9),
                        boxShadow: <BoxShadow>[
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.62),
                            blurRadius: 22,
                            offset: const Offset(0, 16),
                          ),
                          BoxShadow(
                            color: accent.withValues(alpha: 0.18),
                            blurRadius: 26,
                            spreadRadius: 1,
                          ),
                        ],
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(9),
                        child: Image.asset(
                          livre.couverture,
                          fit: BoxFit.cover,
                          errorBuilder: (context, error, stack) => Container(
                            width: mobile ? 166 : 210,
                            height: mobile ? 221 : 280,
                            color: K.surfaceAlt,
                            child: const Icon(
                              Icons.menu_book_rounded,
                              color: K.or,
                              size: 48,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              );

              final details = Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  _badgeBoutique(),
                  const SizedBox(height: 10),
                  Text(
                    livre.titre,
                    style: TextStyle(
                      color: K.text,
                      fontSize: mobile ? 25 : 31,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.9,
                      height: 1.08,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    livre.auteur,
                    style: const TextStyle(color: K.muted, fontSize: 12.5),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    livre.description,
                    maxLines: 4,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: K.muted,
                      fontSize: 12,
                      height: 1.55,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      Puce(
                        texte: '${livre.pages} pages',
                        icone: Icons.description_rounded,
                      ),
                      Puce(texte: livre.langue, icone: Icons.translate_rounded),
                      Puce(
                        texte: 'GUIDE PRATIQUE',
                        icone: Icons.trending_up_rounded,
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: <Widget>[
                      Text(
                        _prixAfficheLivre(livre),
                        style: const TextStyle(
                          color: K.orSoft,
                          fontSize: 27,
                          fontWeight: FontWeight.w900,
                          letterSpacing: -0.8,
                        ),
                      ),
                      const SizedBox(width: 6),
                      const Text(
                        '· téléchargement immédiat',
                        style: TextStyle(color: K.faint, fontSize: 9.5),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: mobile ? double.infinity : 260,
                    child: OrButton(
                      label: 'Prendre sur l’étagère',
                      icone: Icons.pan_tool_alt_rounded,
                      onPressed: () => _ouvrirLivre(livre),
                    ),
                  ),
                  const SizedBox(height: 7),
                  const Text(
                    'Cliquez : le livre quitte l’étagère et s’ouvre devant vous.',
                    style: TextStyle(
                      color: K.faint,
                      fontSize: 9.5,
                      height: 1.4,
                    ),
                  ),
                ],
              );

              return Stack(
                children: <Widget>[
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: mobile ? 292 : 36,
                    child: Container(
                      height: 18,
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(
                          colors: <Color>[
                            Color(0xFF6B4727),
                            Color(0xFF9A6A3D),
                            Color(0xFF3A2415),
                          ],
                        ),
                        borderRadius: BorderRadius.circular(4),
                        boxShadow: <BoxShadow>[
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.55),
                            blurRadius: 16,
                            offset: const Offset(0, 9),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(20),
                    child: mobile
                        ? Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Center(child: couverture),
                              const SizedBox(height: 12),
                              details,
                            ],
                          )
                        : Row(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: <Widget>[
                              couverture,
                              const SizedBox(width: 30),
                              Expanded(child: details),
                              const SizedBox(height: 8),
                            ],
                          ),
                  ),
                ],
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _badgeBoutique() {
    final accent = _boutique.accent;
    return Row(
      children: <Widget>[
        Text(_boutique.drapeau, style: const TextStyle(fontSize: 18)),
        const SizedBox(width: 7),
        Puce(
          texte: '${_boutique.nom.toUpperCase()} · SÉLECTION',
          icone: Icons.storefront_rounded,
          couleur: accent,
        ),
      ],
    );
  }

  Future<void> _payerLivre(LivreEbook livre) async {
    if (_boutique == BoutiqueEbook.maroc) {
      await _payerYoucan(livre);
    } else {
      await _payerSasPayLivre(livre);
    }
  }

  Future<void> _payerSasPayLivre(LivreEbook livre) async {
    final infos = await showDialog<Map<String, String>>(
      context: context,
      builder: (context) => _SasPayBookDialog(
        livre: livre,
        prixAffiche: _prixAfficheLivre(livre),
      ),
    );
    if (infos == null || !mounted) return;
    try {
      final reponse = await Supabase.instance.client.functions.invoke(
        'ebook-africa-checkout',
        body: <String, dynamic>{
          'email': infos['email'],
          'prenom': infos['prenom'],
          'nom': infos['nom'] ?? '',
          'telephone': infos['telephone'] ?? '',
          'pays_code': infos['pays_code'] ?? 'SN',
        },
      );
      final donnees = reponse.data is Map
          ? Map<String, dynamic>.from(reponse.data as Map)
          : <String, dynamic>{};
      final url = donnees['checkout_url']?.toString() ?? '';
      if (url.isEmpty) throw StateError('Paiement indisponible.');
      await ouvrirPaiement(url);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('Paiement impossible : $e')));
    }
  }

  Future<void> _payerYoucan(LivreEbook livre) async {
    final infos = await showDialog<Map<String, String>>(
      context: context,
      builder: (context) => _YoucanFormDialog(
        livre: livre,
        prixAffiche: _prixAfficheLivre(livre),
      ),
    );
    if (infos == null || !mounted) return;
    try {
      final reponse = await Supabase.instance.client.functions.invoke(
        'ebook-maroc-checkout',
        body: <String, dynamic>{
          'email': infos['email'],
          'prenom': infos['prenom'],
          'nom': infos['nom'] ?? '',
        },
      );
      final donnees = reponse.data is Map
          ? Map<String, dynamic>.from(reponse.data as Map)
          : <String, dynamic>{};
      final url = donnees['checkout_url']?.toString() ?? '';
      if (url.isEmpty) throw StateError('Paiement indisponible.');
      await ouvrirPaiement(url);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('Paiement impossible : $e')));
    }
  }

  Future<void> _ouvrirLivre(LivreEbook livre) async {
    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Fermer',
      barrierColor: Colors.black.withValues(alpha: 0.74),
      transitionDuration: const Duration(milliseconds: 460),
      pageBuilder: (context, animation, secondaryAnimation) =>
          _LivreDetailDialog(
            livre: livre,
            prixAffiche: _prixAfficheLivre(livre),
            onCommander: () => _payerLivre(livre),
          ),
      transitionBuilder: (context, animation, secondaryAnimation, child) {
        final courbe = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutCubic,
        );
        return FadeTransition(
          opacity: courbe,
          child: SlideTransition(
            position: Tween<Offset>(
              begin: const Offset(0, 0.10),
              end: Offset.zero,
            ).animate(courbe),
            child: ScaleTransition(
              scale: Tween<double>(begin: 0.94, end: 1).animate(courbe),
              child: child,
            ),
          ),
        );
      },
    );
  }
}

class _SasPayBookDialog extends StatefulWidget {
  const _SasPayBookDialog({required this.livre, required this.prixAffiche});

  final LivreEbook livre;
  final String prixAffiche;

  @override
  State<_SasPayBookDialog> createState() => _SasPayBookDialogState();
}

class _SasPayBookDialogState extends State<_SasPayBookDialog> {
  final TextEditingController _prenom = TextEditingController();
  final TextEditingController _nom = TextEditingController();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _telephone = TextEditingController();
  String? _erreur;

  String _prixLocal() {
    final pays = CountryStore.pays.value;
    final base = widget.livre.prixFcfa ?? 1000;
    final majoration = pays.sasPay ? 1.0 : 1.2;
    final montant = Prix.arrondir(base * pays.taux * majoration, pays.devise);
    final local = Prix.formater(montant, pays.devise);
    if (pays.sasPay) return 'Prix local : $local';
    return 'Prix local : $local · débit en ${pays.deviseYoucan}';
  }

  @override
  void dispose() {
    _prenom.dispose();
    _nom.dispose();
    _email.dispose();
    _telephone.dispose();
    super.dispose();
  }

  void _valider() {
    final pays = CountryStore.pays.value;
    if (_prenom.text.trim().length < 2 ||
        !_email.text.contains('@') ||
        _telephone.text.replaceAll(RegExp(r'\D'), '').length < 6) {
      setState(
        () => _erreur = 'Renseigne ton prénom, ton email et ton téléphone.',
      );
      return;
    }
    Navigator.of(context).pop(<String, String>{
      'prenom': _prenom.text.trim(),
      'nom': _nom.text.trim(),
      'email': _email.text.trim(),
      'telephone': _telephone.text.trim(),
      'pays_code': pays.code,
    });
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: K.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: K.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              const Puce(
                texte: 'PAIEMENT SÉCURISÉ',
                icone: Icons.lock_outline_rounded,
              ),
              const SizedBox(height: 10),
              Text(
                'Recevoir « ${widget.livre.titre} » par email',
                style: const TextStyle(
                  color: K.text,
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                '${widget.prixAffiche} · SasPay en Afrique, YouCan Pay au Maroc et pour le reste du monde.',
                style: const TextStyle(color: K.muted, fontSize: 11),
              ),
              const SizedBox(height: 4),
              Text(
                _prixLocal(),
                style: const TextStyle(
                  color: K.orSoft,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 12),
              const Align(
                alignment: Alignment.centerLeft,
                child: PaysSelector(compact: true),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _prenom,
                decoration: const InputDecoration(labelText: 'Prénom'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _nom,
                decoration: const InputDecoration(labelText: 'Nom'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email de livraison',
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _telephone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Téléphone / mobile money',
                ),
              ),
              if (_erreur != null) ...<Widget>[
                const SizedBox(height: 8),
                Text(
                  _erreur!,
                  style: const TextStyle(color: K.danger, fontSize: 10.5),
                ),
              ],
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: OrButton(
                  label: 'Payer en ligne',
                  icone: Icons.phone_android_rounded,
                  onPressed: _valider,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _YoucanFormDialog extends StatefulWidget {
  const _YoucanFormDialog({required this.livre, required this.prixAffiche});

  final LivreEbook livre;
  final String prixAffiche;

  @override
  State<_YoucanFormDialog> createState() => _YoucanFormDialogState();
}

class _YoucanFormDialogState extends State<_YoucanFormDialog> {
  final TextEditingController _prenom = TextEditingController();
  final TextEditingController _nom = TextEditingController();
  final TextEditingController _email = TextEditingController();
  String? _erreur;

  @override
  void dispose() {
    _prenom.dispose();
    _nom.dispose();
    _email.dispose();
    super.dispose();
  }

  void _valider() {
    if (_prenom.text.trim().length < 2 ||
        !_email.text.contains('@') ||
        !_email.text.contains('.')) {
      setState(() => _erreur = 'Renseignez votre prénom et un email valide.');
      return;
    }
    Navigator.of(context).pop(<String, String>{
      'prenom': _prenom.text.trim(),
      'nom': _nom.text.trim(),
      'email': _email.text.trim(),
    });
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: K.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: K.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const Puce(texte: 'PAIEMENT YOUCAN PAY', icone: Icons.lock_rounded),
            const SizedBox(height: 10),
            Text(
              'Recevoir « ${widget.livre.titre} » par email',
              style: const TextStyle(
                color: K.text,
                fontSize: 16,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              '${widget.prixAffiche} · SasPay en Afrique, YouCan Pay au Maroc et pour le reste du monde.',
              style: const TextStyle(color: K.muted, fontSize: 11),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _prenom,
              decoration: const InputDecoration(labelText: 'Prénom'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _nom,
              decoration: const InputDecoration(labelText: 'Nom (optionnel)'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'Email de livraison',
              ),
            ),
            if (_erreur != null) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                _erreur!,
                style: const TextStyle(color: K.danger, fontSize: 10.5),
              ),
            ],
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: OrButton(
                label: 'Payer avec YouCan Pay',
                icone: Icons.credit_card_rounded,
                onPressed: _valider,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _LivreDetailDialog extends StatelessWidget {
  const _LivreDetailDialog({
    required this.livre,
    required this.prixAffiche,
    required this.onCommander,
  });

  final LivreEbook livre;
  final String prixAffiche;
  final VoidCallback onCommander;

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: K.surface,
      insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: const BorderSide(color: K.border),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 580, maxHeight: 760),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Puce(
                    texte: 'LE LIVRE EST DANS VOS MAINS',
                    icone: Icons.pan_tool_alt_rounded,
                  ),
                  const Spacer(),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(
                      Icons.close_rounded,
                      color: K.muted,
                      size: 20,
                    ),
                    tooltip: 'Fermer',
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Hero(
                    tag: 'livre-${livre.id}',
                    child: Container(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(9),
                        boxShadow: <BoxShadow>[
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.5),
                            blurRadius: 18,
                            offset: const Offset(0, 10),
                          ),
                        ],
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(9),
                        child: Image.asset(
                          livre.couverture,
                          width: 132,
                          height: 176,
                          fit: BoxFit.cover,
                          errorBuilder: (context, error, stack) => Container(
                            width: 132,
                            height: 176,
                            color: K.surfaceAlt,
                            child: const Icon(
                              Icons.menu_book_rounded,
                              color: K.or,
                              size: 40,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 15),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          livre.titre,
                          style: const TextStyle(
                            color: K.text,
                            fontSize: 21,
                            fontWeight: FontWeight.w900,
                            height: 1.15,
                            letterSpacing: -0.5,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          livre.auteur,
                          style: const TextStyle(color: K.muted, fontSize: 12),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          prixAffiche,
                          style: const TextStyle(
                            color: K.orSoft,
                            fontSize: 27,
                            fontWeight: FontWeight.w900,
                            letterSpacing: -0.8,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: <Widget>[
                            Puce(
                              texte: '${livre.pages} pages',
                              icone: Icons.description_rounded,
                            ),
                            Puce(
                              texte: 'PDF',
                              icone: Icons.picture_as_pdf_rounded,
                            ),
                            Puce(
                              texte: livre.langue,
                              icone: Icons.translate_rounded,
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Text(
                livre.description,
                style: const TextStyle(
                  color: K.muted,
                  fontSize: 12.5,
                  height: 1.65,
                ),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: K.bg.withValues(alpha: 0.42),
                  borderRadius: BorderRadius.circular(11),
                  border: Border.all(color: K.border),
                ),
                child: const Row(
                  children: <Widget>[
                    Icon(Icons.lock_rounded, color: K.emeraude, size: 15),
                    SizedBox(width: 7),
                    Expanded(
                      child: Text(
                        'Commande sécurisée : lien de paiement envoyé après confirmation, puis téléchargement du PDF.',
                        style: TextStyle(
                          color: K.faint,
                          fontSize: 10,
                          height: 1.45,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: OrButton(
                  label: 'Commander — $prixAffiche',
                  icone: Icons.shopping_bag_rounded,
                  onPressed: onCommander,
                ),
              ),
              const SizedBox(height: 8),
              const Center(
                child: Text(
                  'Paiement sécurisé YouCan Pay · PDF envoyé par email via Resend.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: K.faint, fontSize: 9.5, height: 1.4),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CarteLivre extends StatelessWidget {
  const _CarteLivre({
    required this.livre,
    required this.prixAffiche,
    required this.onTap,
  });

  final LivreEbook livre;
  final String prixAffiche;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          decoration: BoxDecoration(
            color: K.surface.withValues(alpha: 0.46),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: K.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              ClipRRect(
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(13),
                ),
                child: AspectRatio(
                  aspectRatio: 2 / 3,
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      Image.asset(
                        livre.couverture,
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stack) => Container(
                          color: K.surfaceAlt,
                          child: const Icon(
                            Icons.menu_book_rounded,
                            color: K.or,
                            size: 42,
                          ),
                        ),
                      ),
                      if (livre.nouveau)
                        Positioned(
                          top: 8,
                          left: 8,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: K.bg.withValues(alpha: 0.85),
                              borderRadius: BorderRadius.circular(5),
                              border: Border.all(
                                color: K.or.withValues(alpha: 0.5),
                              ),
                            ),
                            child: const Text(
                              'NOUVEAU',
                              style: TextStyle(
                                color: K.orSoft,
                                fontSize: 7.5,
                                fontWeight: FontWeight.w900,
                                letterSpacing: 0.5,
                              ),
                            ),
                          ),
                        ),
                      Positioned(
                        bottom: 8,
                        right: 8,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: K.bg.withValues(alpha: 0.82),
                            borderRadius: BorderRadius.circular(5),
                          ),
                          child: const Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                Icons.picture_as_pdf_rounded,
                                color: K.or,
                                size: 10,
                              ),
                              SizedBox(width: 3),
                              Text(
                                'PDF',
                                style: TextStyle(
                                  color: K.orSoft,
                                  fontSize: 7.5,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: 0.4,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(11, 10, 11, 11),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      livre.categorie.toUpperCase(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: K.or,
                        fontSize: 7.5,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 0.6,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      livre.titre,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: K.text,
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                        height: 1.2,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      livre.auteur,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: K.muted, fontSize: 9.5),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            prixAffiche,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: K.orSoft,
                              fontSize: 14,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                        const Icon(
                          Icons.arrow_forward_rounded,
                          color: K.muted,
                          size: 15,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LienBoutique extends StatelessWidget {
  const _LienBoutique({
    required this.boutique,
    required this.actuelle,
    required this.onTap,
  });

  final BoutiqueEbook? boutique;
  final bool actuelle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final nom = boutique?.nom ?? 'Boutique e-booklive';
    final drapeau = boutique?.drapeau ?? '🛍️';
    final texte = boutique == null
        ? 'Kits business & Studio Agence'
        : 'Librairie numérique · PDF';
    final accent = boutique?.accent ?? K.or;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(13),
        child: Container(
          padding: const EdgeInsets.fromLTRB(13, 12, 13, 12),
          decoration: BoxDecoration(
            color: actuelle
                ? accent.withValues(alpha: 0.08)
                : K.surface.withValues(alpha: 0.42),
            borderRadius: BorderRadius.circular(13),
            border: Border.all(
              color: actuelle ? accent.withValues(alpha: 0.55) : K.border,
            ),
          ),
          child: Row(
            children: <Widget>[
              Text(drapeau, style: const TextStyle(fontSize: 19)),
              const SizedBox(width: 9),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      nom,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: K.text,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      actuelle ? 'Vous êtes ici' : texte,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: actuelle ? accent : K.muted,
                        fontSize: 9.5,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(
                actuelle
                    ? Icons.check_circle_rounded
                    : Icons.open_in_new_rounded,
                color: actuelle ? accent : K.faint,
                size: 15,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

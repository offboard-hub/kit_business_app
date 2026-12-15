import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/app_state.dart';
import '../core/links.dart';
import '../core/pricing.dart';
import '../core/theme.dart';
import '../widgets/app_header.dart';
import '../widgets/country_picker.dart';
import '../widgets/vitrine_photo.dart';

/// ============================================================================
///  CV AFRICA — générateur de CV pour les jeunes francophones.
///  Formulaire → génération Gemini → aperçu → PDF envoyé par Resend.
/// ============================================================================
class CvAfricaPage extends StatefulWidget {
  const CvAfricaPage({super.key});

  @override
  State<CvAfricaPage> createState() => _CvAfricaPageState();
}

class _CvAfricaPageState extends State<CvAfricaPage> {
  final TextEditingController _prenom = TextEditingController();
  final TextEditingController _nom = TextEditingController();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _telephone = TextEditingController();
  final TextEditingController _ville = TextEditingController();
  final TextEditingController _poste = TextEditingController();
  final TextEditingController _formation = TextEditingController();
  final TextEditingController _experiences = TextEditingController();
  final TextEditingController _parcours = TextEditingController();
  final TextEditingController _competences = TextEditingController();
  final TextEditingController _langues = TextEditingController();
  final TextEditingController _qualites = TextEditingController();
  Uint8List? _photo;

  String _modele = 'moderne';
  String _offre = 'cv';
  bool _chargement = false;
  bool _envoiEnCours = false;
  bool _emailEnvoye = false;
  bool _modeLocal = false;
  String? _erreur;
  String? _message;
  Map<String, dynamic>? _contenu;

  String _formatPrix(int xof) {
    final pays = CountryStore.pays.value;
    if (pays.devise == 'XOF' || pays.devise == 'XAF') {
      return Prix.formater(xof, pays.devise);
    }
    final majore = pays.sasPay ? 1.0 : 1.2;
    final montant = Prix.arrondir(xof * pays.taux * majore, pays.devise);
    return Prix.formater(montant, pays.devise);
  }

  String get _prix => _formatPrix(_prixXof);

  String get _offreCourte => switch (_offre) {
    'cv_lettre' => 'CV + lettre',
    'pack' => 'Pack Africa (CV + lettre + entretien)',
    _ => 'CV seul',
  };

  int get _prixXof => switch (_offre) {
    'cv_lettre' => 3000,
    'pack' => 4549,
    _ => 2000,
  };

  String get _prixLocal {
    final pays = CountryStore.pays.value;
    if (pays.devise == 'XOF' || pays.devise == 'XAF') {
      return Prix.formater(_prixXof, pays.devise);
    }
    final majore = pays.sasPay ? 1.0 : 1.2;
    final montant = Prix.arrondir(_prixXof * pays.taux * majore, pays.devise);
    final local = Prix.formater(montant, pays.devise);
    return pays.sasPay ? local : '$local · débit ${pays.deviseYoucan}';
  }

  @override
  void initState() {
    super.initState();
    CountryStore.pays.addListener(_paysChange);
  }

  void _paysChange() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    CountryStore.pays.removeListener(_paysChange);
    for (final c in <TextEditingController>[
      _prenom,
      _nom,
      _email,
      _telephone,
      _ville,
      _poste,
      _formation,
      _experiences,
      _parcours,
      _competences,
      _langues,
      _qualites,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  String? get _photoBase64 => _photo == null ? null : base64Encode(_photo!);

  Future<void> _choisirPhoto() async {
    try {
      final fichier = await FilePicker.pickFile(type: FileType.image);
      if (fichier == null) return;
      final octets = await fichier.readAsBytes();
      if (octets.isEmpty) return;
      if (octets.length > 2_000_000) {
        setState(() => _erreur = 'La photo doit faire moins de 2 Mo.');
        return;
      }
      setState(() {
        _photo = octets;
        _erreur = null;
      });
    } catch (e) {
      setState(() => _erreur = 'Impossible de charger la photo : $e');
    }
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
                    image: 'assets/splash/vendeuse-live.webp',
                    badge: 'CV AFRICA',
                    titre: 'Ton CV avec photo, parcours et motivations.',
                    sousTitre: 'Prépare un CV professionnel, une lettre et un entretien avec l’accompagnement d’Awa.',
                    hauteur: 180,
                    alignment: Alignment.topCenter,
                  ),
                ),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1120),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 14, 20, 80),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          _hero(),
                          const SizedBox(height: 22),
                          LayoutBuilder(
                            builder: (context, contraintes) {
                              final large = contraintes.maxWidth > 880;
                              final formulaire = _formulaire();
                              final apercu = _apercu();
                              if (!large) {
                                return Column(
                                  children: <Widget>[
                                    formulaire,
                                    const SizedBox(height: 18),
                                    apercu,
                                  ],
                                );
                              }
                              return Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Expanded(flex: 7, child: formulaire),
                                  const SizedBox(width: 18),
                                  Expanded(flex: 5, child: apercu),
                                ],
                              );
                            },
                          ),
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
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: K.emeraude.withValues(alpha: 0.30)),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(23),
        child: Stack(
          children: <Widget>[
            Positioned(
              right: -30,
              top: -35,
              child: Icon(
                Icons.description_rounded,
                size: 230,
                color: K.emeraude.withValues(alpha: 0.08),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 22, 22, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      const Puce(
                        texte: 'CV AFRICA · EBOOK AFRICA',
                        icone: Icons.auto_awesome_rounded,
                        couleur: K.emeraude,
                      ),
                      const Spacer(),
                      Text(
                        _formatPrix(2000),
                        style: TextStyle(
                          color: K.orSoft,
                          fontSize: 14,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  const Text(
                    'Ton CV professionnel,\nprêt en 2 minutes.',
                    style: TextStyle(
                      color: K.text,
                      fontSize: 32,
                      fontWeight: FontWeight.w900,
                      height: 1.08,
                      letterSpacing: -1.1,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Réponds à quelques questions. L’IA rédige ton profil, tes expériences '
                    'et tes compétences. Tu reçois ton CV PDF par email via Resend.',
                    style: TextStyle(
                      color: K.muted,
                      fontSize: 12.5,
                      height: 1.6,
                    ),
                  ),
                  const SizedBox(height: 14),
                  const Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      Puce(
                        texte: 'PDF professionnel',
                        icone: Icons.picture_as_pdf_rounded,
                      ),
                      Puce(
                        texte: 'Livraison email',
                        icone: Icons.mark_email_read_rounded,
                      ),
                      Puce(
                        texte: 'Modèles modernes',
                        icone: Icons.palette_rounded,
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

  Widget _formulaire() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        GlassCard(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              _titreSection(
                '1. Ton identité',
                'Les infos qui apparaîtront en haut du CV.',
              ),
              const SizedBox(height: 10),
              const Align(
                alignment: Alignment.centerLeft,
                child: PaysSelector(compact: true),
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      color: K.surfaceAlt,
                      shape: BoxShape.circle,
                      border: Border.all(color: K.border),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: _photo == null
                        ? const Icon(
                            Icons.person_rounded,
                            color: K.muted,
                            size: 32,
                          )
                        : Image.memory(_photo!, fit: BoxFit.cover),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        const Text(
                          'Photo du CV (optionnelle)',
                          style: TextStyle(
                            color: K.text,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 3),
                        const Text(
                          'JPG ou PNG, 2 Mo maximum. Elle apparaîtra en haut du PDF.',
                          style: TextStyle(
                            color: K.muted,
                            fontSize: 9.5,
                            height: 1.4,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 6,
                          children: <Widget>[
                            TextButton.icon(
                              onPressed: _choisirPhoto,
                              icon: const Icon(
                                Icons.add_a_photo_outlined,
                                size: 15,
                              ),
                              label: Text(
                                _photo == null
                                    ? 'Ajouter une photo'
                                    : 'Changer',
                              ),
                              style: TextButton.styleFrom(
                                foregroundColor: K.orSoft,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 4,
                                ),
                                visualDensity: VisualDensity.compact,
                              ),
                            ),
                            if (_photo != null)
                              TextButton.icon(
                                onPressed: () => setState(() => _photo = null),
                                icon: const Icon(
                                  Icons.delete_outline_rounded,
                                  size: 15,
                                ),
                                label: const Text('Retirer'),
                                style: TextButton.styleFrom(
                                  foregroundColor: K.danger,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 4,
                                  ),
                                  visualDensity: VisualDensity.compact,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(child: _champ(_prenom, 'Prénom', 'Fatima')),
                  const SizedBox(width: 10),
                  Expanded(child: _champ(_nom, 'Nom', 'El Mansour')),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: _champ(
                      _email,
                      'Email',
                      'toi@email.com',
                      keyboard: TextInputType.emailAddress,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _champ(
                      _telephone,
                      'Téléphone',
                      '+212 6…',
                      keyboard: TextInputType.phone,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: _champ(_ville, 'Ville / pays', 'Casablanca, Maroc'),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _champ(_poste, 'Poste visé', 'Assistant marketing'),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        GlassCard(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              _titreSection(
                '2. Ton parcours',
                'Écris simplement, l’IA met en forme.',
              ),
              const SizedBox(height: 10),
              _champ(
                _formation,
                'Formation',
                'Licence en marketing — Université de Rabat, 2024',
              ),
              const SizedBox(height: 10),
              _champ(
                _experiences,
                'Expériences / projets',
                'Une expérience par ligne. Ex.: Stage commercial chez X — prospection, 20 clients/semaine',
                maxLines: 4,
              ),
              const SizedBox(height: 10),
              _champ(
                _parcours,
                'Parcours & motivations',
                'Explique en quelques phrases ton parcours, ce que tu as appris, ce que tu veux accomplir et pourquoi ce poste.',
                maxLines: 5,
              ),
              const SizedBox(height: 10),
              _champ(
                _competences,
                'Compétences',
                'Marketing, Excel, Canva, vente, réseaux sociaux',
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: _champ(
                      _langues,
                      'Langues',
                      'Français, darija, anglais',
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _champ(
                      _qualites,
                      'Qualités',
                      'Organisée, motivée, autonome',
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        GlassCard(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              _titreSection(
                '3. Choisis ton offre',
                'Tu peux commencer par le CV seul ou prendre le pack complet.',
              ),
              const SizedBox(height: 10),
              _offreCarte(
                'cv',
                'CV seul',
                _formatPrix(2000),
                'CV PDF professionnel livré par email.',
              ),
              const SizedBox(height: 8),
              _offreCarte(
                'cv_lettre',
                'CV + lettre',
                _formatPrix(3000),
                'CV PDF + lettre de motivation personnalisée.',
              ),
              const SizedBox(height: 8),
              _offreCarte(
                'pack',
                'Pack Africa',
                _formatPrix(4549),
                'CV + lettre + 5 questions d’entretien avec conseils.',
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        GlassCard(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              _titreSection(
                '4. Choisis ton style',
                'Trois modèles professionnels.',
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: _modeleCarte(
                      'moderne',
                      'Moderne',
                      const Color(0xFF34D399),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _modeleCarte(
                      'classique',
                      'Classique',
                      const Color(0xFF93C5FD),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _modeleCarte(
                      'creatif',
                      'Créatif',
                      const Color(0xFFF0A6B8),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              OrButton(
                label: 'Générer mon CV',
                icone: Icons.auto_awesome_rounded,
                chargement: _chargement,
                onPressed: _chargement ? null : () => _generer(),
              ),
              if (_erreur != null) ...<Widget>[
                const SizedBox(height: 10),
                Text(
                  _erreur!,
                  style: const TextStyle(color: K.danger, fontSize: 11.5),
                ),
              ],
              if (_message != null) ...<Widget>[
                const SizedBox(height: 10),
                Text(
                  _message!,
                  style: const TextStyle(
                    color: K.emeraude,
                    fontSize: 11.5,
                    height: 1.4,
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _apercu() {
    final contenu = _contenu;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        GlassCard(
          padding: const EdgeInsets.all(14),
          child: contenu == null
              ? _placeholder()
              : _CvPreview(
                  prenom: _prenom.text.trim(),
                  nom: _nom.text.trim(),
                  email: _email.text.trim(),
                  telephone: _telephone.text.trim(),
                  ville: _ville.text.trim(),
                  poste: _poste.text.trim(),
                  langues: _langues.text.trim(),
                  modele: _modele,
                  photo: _photo,
                  contenu: contenu,
                ),
        ),
        if (contenu != null &&
            _offre != 'cv' &&
            (contenu['lettre']?.toString().trim().isNotEmpty ??
                false)) ...<Widget>[
          const SizedBox(height: 12),
          _LettreApercu(texte: contenu['lettre'].toString()),
        ],
        if (contenu != null &&
            _offre == 'pack' &&
            contenu['entretien'] is List &&
            (contenu['entretien'] as List).isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _EntretienApercu(entretien: contenu['entretien'] as List),
        ],
        const SizedBox(height: 12),
        GlassCard(
          padding: const EdgeInsets.fromLTRB(15, 14, 15, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              const Text(
                'Recevoir mon CV',
                style: TextStyle(
                  color: K.text,
                  fontSize: 14,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                'Offre sélectionnée : $_offreCourte',
                style: const TextStyle(
                  color: K.emeraude,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 5),
              const Text(
                'PDF professionnel envoyé par email via Resend après paiement sécurisé (SasPay ou YouCan Pay). Vérifie ton adresse et ton pays.',
                style: TextStyle(color: K.muted, fontSize: 10.5, height: 1.5),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 10,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Text(
                    _prix,
                    style: const TextStyle(
                      color: K.orSoft,
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const Puce(
                    texte: 'SasPay · YouCan Pay',
                    icone: Icons.lock_outline_rounded,
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'Prix local : $_prixLocal',
                style: const TextStyle(
                  color: K.orSoft,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 10),
              OrButton(
                label: _emailEnvoye ? 'CV envoyé ✓' : 'Payer en ligne',
                icone: _emailEnvoye
                    ? Icons.check_rounded
                    : Icons.mark_email_read_rounded,
                chargement: _envoiEnCours,
                onPressed: _envoiEnCours || contenu == null || _emailEnvoye
                    ? null
                    : _payerSasPay,
              ),
              if (_modeLocal) ...<Widget>[
                const SizedBox(height: 8),
                const Text(
                  'Aperçu local : le backend CV Africa n’est pas encore déployé. L’email sera actif après déploiement.',
                  style: TextStyle(color: K.faint, fontSize: 9.5, height: 1.4),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _placeholder() {
    return Container(
      height: 330,
      decoration: BoxDecoration(
        color: const Color(0xFFF7F5F0),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: K.border),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: <Widget>[
          Icon(Icons.description_rounded, size: 48, color: K.faint),
          const SizedBox(height: 8),
          const Text(
            'Ton CV apparaîtra ici',
            style: TextStyle(
              color: Color(0xFF334155),
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 4),
          const Text(
            'Remplis le formulaire puis clique sur « Générer mon CV ».',
            textAlign: TextAlign.center,
            style: TextStyle(color: Color(0xFF64748B), fontSize: 10.5),
          ),
        ],
      ),
    );
  }

  Widget _titreSection(String titre, String sousTitre) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          titre,
          style: const TextStyle(
            color: K.text,
            fontSize: 14,
            fontWeight: FontWeight.w900,
          ),
        ),
        const SizedBox(height: 2),
        Text(sousTitre, style: const TextStyle(color: K.muted, fontSize: 10.5)),
      ],
    );
  }

  Widget _champ(
    TextEditingController controller,
    String label,
    String hint, {
    int maxLines = 1,
    TextInputType? keyboard,
  }) {
    return TextField(
      controller: controller,
      maxLines: maxLines,
      keyboardType: keyboard,
      style: const TextStyle(color: K.text, fontSize: 12),
      decoration: InputDecoration(labelText: label, hintText: hint),
    );
  }

  Widget _offreCarte(String code, String titre, String prix, String detail) {
    final actif = _offre == code;
    return GestureDetector(
      onTap: () => setState(() {
        _offre = code;
        _contenu = null;
        _emailEnvoye = false;
      }),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        decoration: BoxDecoration(
          color: actif
              ? K.emeraude.withValues(alpha: 0.09)
              : K.surface.withValues(alpha: 0.30),
          borderRadius: BorderRadius.circular(11),
          border: Border.all(
            color: actif ? K.emeraude.withValues(alpha: 0.65) : K.border,
            width: actif ? 1.4 : 1,
          ),
        ),
        child: Row(
          children: <Widget>[
            Icon(
              actif
                  ? Icons.radio_button_checked_rounded
                  : Icons.radio_button_off_rounded,
              color: actif ? K.emeraude : K.faint,
              size: 17,
            ),
            const SizedBox(width: 9),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          titre,
                          style: TextStyle(
                            color: K.text,
                            fontSize: 12,
                            fontWeight: actif
                                ? FontWeight.w800
                                : FontWeight.w600,
                          ),
                        ),
                      ),
                      Text(
                        prix,
                        style: const TextStyle(
                          color: K.orSoft,
                          fontSize: 12,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    detail,
                    style: const TextStyle(
                      color: K.muted,
                      fontSize: 9.5,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _modeleCarte(String code, String nom, Color couleur) {
    final actif = _modele == code;
    return GestureDetector(
      onTap: () => setState(() => _modele = code),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          color: actif
              ? couleur.withValues(alpha: 0.12)
              : K.surface.withValues(alpha: 0.35),
          borderRadius: BorderRadius.circular(11),
          border: Border.all(
            color: actif ? couleur : K.border,
            width: actif ? 1.5 : 1,
          ),
        ),
        child: Column(
          children: <Widget>[
            Container(
              width: 28,
              height: 38,
              decoration: BoxDecoration(
                color: couleur.withValues(alpha: 0.25),
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: couleur),
              ),
            ),
            const SizedBox(height: 6),
            Text(
              nom,
              style: TextStyle(
                color: actif ? K.text : K.muted,
                fontSize: 10,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Map<String, dynamic> _contenuLocal() {
    final experiences = _experiences.text
        .split(RegExp(r'\n+'))
        .map((l) => l.replaceFirst(RegExp(r'^[-•*]\s*'), '').trim())
        .where((l) => l.isNotEmpty)
        .take(5)
        .toList();
    return <String, dynamic>{
      'profil':
          'Je suis ${_prenom.text.trim()} ${_nom.text.trim()}, candidat(e) au poste de ${_poste.text.trim()}. '
          'Ma formation et mes projets m’ont permis de développer des compétences concrètes que je souhaite mettre au service d’une équipe ambitieuse.',
      'experiences': experiences.isEmpty
          ? <String>[
              'Réalisation de projets académiques et personnels en lien avec le poste visé.',
              'Travail en équipe, organisation et respect des délais.',
            ]
          : experiences,
      'competences': _competences.text
          .split(RegExp(r'[,;]+'))
          .map((e) => e.trim())
          .where((e) => e.isNotEmpty)
          .take(7)
          .toList(),
      'qualites': _qualites.text
          .split(RegExp(r'[,;]+'))
          .map((e) => e.trim())
          .where((e) => e.isNotEmpty)
          .take(3)
          .toList(),
      'lettre': _offre == 'cv'
          ? ''
          : 'Votre offre de ${_poste.text.trim()} correspond à mon projet professionnel. '
                'Ma formation et mes projets m’ont permis de développer des compétences concrètes. '
                'Je souhaite mettre à profit ma motivation pour contribuer à vos résultats.',
      'entretien': _offre == 'pack'
          ? <Map<String, String>>[
              {
                'question': 'Présentez-vous en quelques phrases.',
                'reponse': 'Donnez votre formation, votre projet et une réalisation concrète en lien avec le poste.',
              },
              {
                'question': 'Pourquoi ce poste et cette entreprise ?',
                'reponse': 'Reliez vos compétences aux missions de l’offre et montrez votre motivation.',
              },
              {
                'question': 'Parlez-moi d’un projet dont vous êtes fier(e).',
                'reponse':
                    'Décrivez le contexte, votre action et le résultat obtenu.',
              },
              {
                'question':
                    'Quelles sont vos forces et vos axes d’amélioration ?',
                'reponse': 'Citez deux forces utiles au poste et un axe sur lequel vous travaillez.',
              },
              {
                'question': 'Avez-vous des questions ?',
                'reponse': 'Préparez une question sur les missions, l’équipe ou les priorités des trois premiers mois.',
              },
            ]
          : <Map<String, String>>[],
    };
  }

  Future<void> _payerSasPay() async {
    final pays = CountryStore.pays.value;
    if (_prenom.text.trim().length < 2 ||
        _nom.text.trim().length < 2 ||
        !_email.text.contains('@') ||
        _poste.text.trim().length < 3) {
      setState(
        () => _erreur =
            'Renseigne ton prénom, ton nom, un email valide et le poste visé.',
      );
      return;
    }
    setState(() {
      _erreur = null;
      _message = null;
      _envoiEnCours = true;
    });
    try {
      final reponse = await Supabase.instance.client.functions.invoke(
        'cv-africa-checkout',
        body: <String, dynamic>{
          'prenom': _prenom.text.trim(),
          'nom': _nom.text.trim(),
          'email': _email.text.trim(),
          'telephone': _telephone.text.trim(),
          'ville': _ville.text.trim(),
          'poste': _poste.text.trim(),
          'formation': _formation.text.trim(),
          'experiences': _experiences.text.trim(),
          'parcours': _parcours.text.trim(),
          'photo_base64': _photoBase64,
          'competences': _competences.text.trim(),
          'langues': _langues.text.trim(),
          'qualites': _qualites.text.trim(),
          'template': _modele,
          'offre': _offre,
          'pays_code': pays.code,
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
      setState(() => _erreur = 'Paiement impossible : $e');
    } finally {
      if (mounted) setState(() => _envoiEnCours = false);
    }
  }

  Future<void> _generer({bool envoyer = false}) async {
    if (_prenom.text.trim().length < 2 ||
        _nom.text.trim().length < 2 ||
        !_email.text.contains('@') ||
        _poste.text.trim().length < 3) {
      setState(
        () => _erreur =
            'Renseigne ton prénom, ton nom, un email valide et le poste visé.',
      );
      return;
    }
    setState(() {
      _erreur = null;
      _message = null;
      if (envoyer) {
        _envoiEnCours = true;
      } else {
        _chargement = true;
      }
      _emailEnvoye = false;
      _modeLocal = false;
    });

    try {
      final reponse = await Supabase.instance.client.functions.invoke(
        'cv-africa',
        body: <String, dynamic>{
          'prenom': _prenom.text.trim(),
          'nom': _nom.text.trim(),
          'email': _email.text.trim(),
          'telephone': _telephone.text.trim(),
          'ville': _ville.text.trim(),
          'poste': _poste.text.trim(),
          'formation': _formation.text.trim(),
          'experiences': _experiences.text.trim(),
          'parcours': _parcours.text.trim(),
          'photo_base64': _photoBase64,
          'competences': _competences.text.trim(),
          'langues': _langues.text.trim(),
          'qualites': _qualites.text.trim(),
          'template': _modele,
          'offre': _offre,
          'envoyer': envoyer,
        },
      );
      final donnees = reponse.data is Map
          ? Map<String, dynamic>.from(reponse.data as Map)
          : <String, dynamic>{};
      final contenu = donnees['contenu'];
      if (contenu is Map) {
        setState(() {
          _contenu = Map<String, dynamic>.from(contenu);
          _message = donnees['message']?.toString();
          _emailEnvoye = donnees['email_envoye'] == true;
        });
      } else {
        throw StateError('Réponse CV vide.');
      }
    } catch (e) {
      // Repli local pour que l’aperçu reste utilisable avant déploiement.
      setState(() {
        _contenu = _contenuLocal();
        _modeLocal = true;
        _message = envoyer
            ? 'Aperçu généré localement. L’envoi email nécessite le déploiement de cv-africa.'
            : 'Aperçu généré localement. Déploie cv-africa pour la génération IA.';
      });
    } finally {
      if (mounted) {
        setState(() {
          _chargement = false;
          _envoiEnCours = false;
        });
      }
    }
  }
}

class _LettreApercu extends StatelessWidget {
  const _LettreApercu({required this.texte});

  final String texte;

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Row(
            children: <Widget>[
              Puce(
                texte: 'LETTRE DE MOTIVATION',
                icone: Icons.mail_outline_rounded,
                couleur: K.emeraude,
              ),
            ],
          ),
          const SizedBox(height: 9),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFDF7),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: const Color(0xFFE5DECF)),
            ),
            child: Text(
              texte,
              style: const TextStyle(
                color: Color(0xFF334155),
                fontSize: 10,
                height: 1.65,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EntretienApercu extends StatelessWidget {
  const _EntretienApercu({required this.entretien});

  final List entretien;

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Puce(
            texte: 'PRÉPARATION ENTRETIEN · 5 QUESTIONS',
            icone: Icons.record_voice_over_rounded,
            couleur: K.or,
          ),
          const SizedBox(height: 9),
          for (var i = 0; i < entretien.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 9),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'Q${i + 1}. ${entretien[i] is Map ? entretien[i]['question'] ?? '' : ''}',
                    style: const TextStyle(
                      color: K.text,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    entretien[i] is Map
                        ? '${entretien[i]['reponse'] ?? ''}'
                        : '',
                    style: const TextStyle(
                      color: K.muted,
                      fontSize: 9.5,
                      height: 1.45,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _CvPreview extends StatelessWidget {
  const _CvPreview({
    required this.prenom,
    required this.nom,
    required this.email,
    required this.telephone,
    required this.ville,
    required this.poste,
    required this.langues,
    required this.modele,
    required this.photo,
    required this.contenu,
  });

  final String prenom;
  final String nom;
  final String email;
  final String telephone;
  final String ville;
  final String poste;
  final String langues;
  final String modele;
  final Uint8List? photo;
  final Map<String, dynamic> contenu;

  Color get _accent => switch (modele) {
    'classique' => const Color(0xFF1E3A8A),
    'creatif' => const Color(0xFF9D4B63),
    _ => const Color(0xFF0F766E),
  };

  List<String> _liste(String cle) {
    final valeur = contenu[cle];
    if (valeur is List) return valeur.map((e) => e.toString()).toList();
    return const <String>[];
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 18),
      decoration: BoxDecoration(
        color: const Color(0xFFFBF9F4),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE5DECF)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(13),
            decoration: BoxDecoration(
              color: _accent,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        '$prenom $nom'.toUpperCase(),
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        poste,
                        style: const TextStyle(
                          color: Colors.white70,
                          fontSize: 10.5,
                        ),
                      ),
                      const SizedBox(height: 5),
                      Text(
                        [
                          email,
                          telephone,
                          ville,
                        ].where((e) => e.isNotEmpty).join('  ·  '),
                        style: const TextStyle(
                          color: Colors.white60,
                          fontSize: 8,
                        ),
                      ),
                    ],
                  ),
                ),
                if (photo != null) ...<Widget>[
                  const SizedBox(width: 10),
                  ClipOval(
                    child: Image.memory(
                      photo!,
                      width: 52,
                      height: 52,
                      fit: BoxFit.cover,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          _section('PROFIL', Text(contenu['profil']?.toString() ?? '')),
          _section(
            'EXPÉRIENCES & PROJETS',
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: _liste('experiences')
                  .map(
                    (e) => Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Text(
                        '•  $e',
                        style: const TextStyle(
                          color: Color(0xFF334155),
                          fontSize: 9,
                          height: 1.4,
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          _section(
            'COMPÉTENCES',
            Wrap(
              spacing: 5,
              runSpacing: 5,
              children: _liste('competences')
                  .map(
                    (e) => Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: _accent.withValues(alpha: 0.10),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        e,
                        style: TextStyle(
                          color: _accent,
                          fontSize: 7.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          _section(
            'LANGUES & QUALITÉS',
            Text(
              [
                langues,
                _liste('qualites').join(' · '),
              ].where((e) => e.isNotEmpty).join('  ·  '),
              style: const TextStyle(
                color: Color(0xFF334155),
                fontSize: 9,
                height: 1.5,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _section(String titre, Widget enfant) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            titre,
            style: TextStyle(
              color: _accent,
              fontSize: 8,
              fontWeight: FontWeight.w900,
              letterSpacing: 1,
            ),
          ),
          const SizedBox(height: 3),
          enfant,
        ],
      ),
    );
  }
}

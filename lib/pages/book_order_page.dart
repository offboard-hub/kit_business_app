import 'dart:async';

import 'package:flutter/material.dart';

import '../core/derniere_commande.dart';
import '../core/links.dart';
import '../core/theme.dart';
import '../services/api.dart';
import '../widgets/app_header.dart';
import '../widgets/whatsapp.dart';

/// Page de suivi et de téléchargement des produits achetés.
class BookOrderPage extends StatefulWidget {
  const BookOrderPage({super.key, required this.orderId});

  final String orderId;

  @override
  State<BookOrderPage> createState() => _BookOrderPageState();
}

class _BookOrderPageState extends State<BookOrderPage> {
  Map<String, dynamic>? _statut;
  String? _erreur;
  bool _chargement = true;
  Timer? _minuteur;
  DateTime? _derniereVerification;

  @override
  void initState() {
    super.initState();
    // Une fois la commande ouverte, on ne redirige plus automatiquement ici.
    DerniereCommande.effacer();
    _verifierPaiement();
    _charger();
    _minuteur = Timer.periodic(const Duration(seconds: 5), (_) async {
      await _verifierPaiement();
      await _charger(silencieux: true);
    });
  }

  @override
  void dispose() {
    _minuteur?.cancel();
    super.dispose();
  }

  /// Déclenche la vérification active du paiement (surtout utile si le webhook
  /// YouCan/SasPay arrive en retard). Throttle à 10 s.
  Future<void> _verifierPaiement() async {
    final maintenant = DateTime.now();
    final derniere = _derniereVerification;
    if (derniere != null && maintenant.difference(derniere).inSeconds < 10) return;
    _derniereVerification = maintenant;
    try {
      await ApiService.verifierPaiement(orderId: widget.orderId);
    } catch (_) {
      // Le statut de la commande reste la source d'affichage.
    }
    if (mounted) setState(() {});
  }

  Future<void> _charger({bool silencieux = false}) async {
    if (!silencieux) setState(() => _chargement = true);
    try {
      final statut = await ApiService.statutBook(orderId: widget.orderId);
      if (!mounted) return;
      setState(() {
        _statut = statut;
        _chargement = false;
        _erreur = statut == null ? 'Commande introuvable.' : null;
      });
      if (statut != null && statut['statut'] == 'LIVRE') {
        _minuteur?.cancel();
      }
    } catch (erreur) {
      if (!mounted) return;
      setState(() {
        _chargement = false;
        _erreur = erreur is ApiException ? erreur.message : 'Impossible de charger la commande.';
      });
    }
  }

  Future<void> _relancer() async {
    setState(() => _chargement = true);
    try {
      await ApiService.verifierPaiement(orderId: widget.orderId);
    } catch (_) {
      // La vérification serveur répond même en cas de génération en échec.
    }
    await _charger();
  }

  String _libelle(String type) {
    switch (type) {
      case 'livre':
        return 'Livre stratégique';
      case 'prompts':
        return '15 prompts + 10 scripts WhatsApp';
      case 'sheet':
        return 'Sheet de gestion (ancienne offre)';
      case 'site':
        return 'Site vitrine';
      default:
        return type;
    }
  }

  IconData _icone(String type) {
    switch (type) {
      case 'livre':
        return Icons.menu_book_rounded;
      case 'prompts':
        return Icons.auto_awesome_rounded;
      case 'site':
        return Icons.language_rounded;
      default:
        return Icons.table_chart_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    final statut = _statut;
    final produits = (statut?['produits'] as List<dynamic>? ?? const <dynamic>[]);
    final livre = statut?['statut'] == 'LIVRE';
    final enCours = statut?['statut'] == 'EN_COURS' || statut?['statut'] == 'PAYE';
    final echecPaiement =
        statut?['failed'] == true || statut?['paiement_statut'] == 'ECHEC';
    final erreurGeneration = statut?['statut'] == 'ERREUR' && !echecPaiement;
    final enErreur = erreurGeneration || echecPaiement;
    final paiementStatut = '${statut?['paiement_statut'] ?? ''}';
    final paiementEnAttente = !livre && !enErreur &&
        (paiementStatut.isEmpty || paiementStatut == 'EN_ATTENTE');

    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          bottom: false,
          child: SingleChildScrollView(
            child: Column(
              children: <Widget>[
                const AppHeader(),
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 760),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 18, 20, 80),
                      child: Column(
                        children: <Widget>[
                          Icon(
                            livre
                                ? Icons.check_circle_rounded
                                : (enErreur
                                    ? Icons.error_outline_rounded
                                    : Icons.hourglass_top_rounded),
                            size: 56,
                            color: livre
                                ? K.success
                                : (enErreur ? K.danger : K.gold),
                          ),
                          const SizedBox(height: 14),
                          Text(
                            livre
                                ? 'Vos produits sont prêts'
                                : (echecPaiement
                                    ? 'Paiement non confirmé'
                                    : (paiementEnAttente
                                        ? 'Paiement en attente de confirmation'
                                        : 'Paiement reçu, préparation en cours')),
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: K.sand,
                              fontSize: 25,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          if (statut?['numero_commande'] != null) ...<Widget>[
                            const SizedBox(height: 8),
                            Text(
                              '${statut!['numero_commande']}',
                              style: const TextStyle(
                                color: K.gold,
                                fontSize: 20,
                                fontWeight: FontWeight.w900,
                                letterSpacing: 0.5,
                              ),
                            ),
                          ],
                          const SizedBox(height: 8),
                          Text(
                            livre
                                ? 'Téléchargez chaque produit ci-dessous. Les mêmes liens vous ont été envoyés par email.'
                                : (echecPaiement
                                    ? 'Le paiement n\'a pas été confirmé. Aucun montant ne sera débité si le paiement a échoué.'
                                    : (paiementEnAttente
                                        ? 'Si vous venez de payer, la confirmation peut prendre quelques instants. Actualisez ou vérifiez maintenant.'
                                        : (erreurGeneration
                                            ? 'La génération a échoué après un incident technique. Vos produits sont relancés automatiquement ; vous pouvez aussi relancer maintenant.'
                                            : 'La génération du livre et des prompts peut prendre quelques minutes. Cette page se met à jour automatiquement.'))),
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: K.mist, fontSize: 13, height: 1.55),
                          ),
                          const SizedBox(height: 22),
                          if (paiementEnAttente)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 18),
                              child: OrButton(
                                label: 'J\'ai payé, vérifier maintenant',
                                icone: Icons.refresh_rounded,
                                hauteur: 44,
                                onPressed: _relancer,
                              ),
                            ),
                          if (echecPaiement)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 18),
                              child: GlassCard(
                                child: Column(
                                  children: <Widget>[
                                    const Text(
                                      'Le paiement a échoué ou a été annulé. Vous pouvez relancer l\'achat.',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(color: K.danger, fontSize: 12, height: 1.5),
                                    ),
                                    const SizedBox(height: 12),
                                    OrButton(
                                      label: 'Retour à la boutique',
                                      icone: Icons.shopping_bag_rounded,
                                      hauteur: 44,
                                      onPressed: () =>
                                          Navigator.pushNamed(context, '/boutique'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          else if (erreurGeneration)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 18),
                              child: GlassCard(
                                child: Column(
                                  children: <Widget>[
                                    const Text(
                                      'La génération sera retentée automatiquement (5 tentatives maximum). '
                                      'Vous pouvez aussi la relancer manuellement.',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(color: K.mist, fontSize: 12, height: 1.5),
                                    ),
                                    const SizedBox(height: 12),
                                    OrButton(
                                      label: 'Relancer la génération',
                                      icone: Icons.refresh_rounded,
                                      hauteur: 44,
                                      onPressed: _relancer,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          if (_chargement)
                            const Padding(
                              padding: EdgeInsets.all(30),
                              child: CircularProgressIndicator(color: K.gold),
                            )
                          else if (_erreur != null)
                            GlassCard(
                              child: Column(
                                children: <Widget>[
                                  Text(_erreur!, textAlign: TextAlign.center, style: const TextStyle(color: K.mist)),
                                  const SizedBox(height: 12),
                                  TextButton(
                                    onPressed: () => _charger(),
                                    child: const Text('Réessayer', style: TextStyle(color: K.gold)),
                                  ),
                                ],
                              ),
                            )
                          else ...<Widget>[
                            if (enCours)
                              const Padding(
                                padding: EdgeInsets.only(bottom: 16),
                                child: LinearProgressIndicator(color: K.gold, backgroundColor: K.border),
                              ),
                            for (final produit in produits) _carteProduit(produit),
                          ],
                          const SizedBox(height: 22),
                          Row(
                            children: <Widget>[
                              Expanded(
                                child: OrButton(
                                  label: 'Mon espace',
                                  icone: Icons.person_rounded,
                                  onPressed: () => Navigator.pushNamed(context, '/mon-espace'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: () => Navigator.pushNamed(context, '/boutique'),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: K.sand,
                                    side: const BorderSide(color: K.border),
                                    padding: const EdgeInsets.symmetric(vertical: 15),
                                  ),
                                  child: const Text('La Boutique'),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                          const AideWhatsApp(pleinLargeur: true),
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

  Widget _carteProduit(dynamic brut) {
    final produit = brut as Map<String, dynamic>;
    final type = '${produit['type'] ?? ''}';
    final pret = produit['statut'] == 'PRET';
    final erreur = produit['statut'] == 'ERREUR';
    final lien = produit['lien']?.toString();

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: GlassCard(
        child: Row(
          children: <Widget>[
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(
                color: K.gold.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(13),
              ),
              child: Icon(_icone(type), color: K.gold, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    _libelle(type),
                    style: const TextStyle(color: K.sand, fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    erreur
                        ? 'Erreur de génération — contactez le support.'
                        : pret
                            ? 'Prêt à télécharger'
                            : 'En préparation…',
                    style: TextStyle(
                      color: erreur ? K.danger : (pret ? K.success : K.mist),
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
            if (pret && lien != null)
              TextButton.icon(
                onPressed: () => ouvrirLien(lien),
                icon: const Icon(Icons.download_rounded, size: 16),
                label: const Text('Ouvrir'),
                style: TextButton.styleFrom(foregroundColor: K.gold),
              ),
          ],
        ),
      ),
    );
  }
}

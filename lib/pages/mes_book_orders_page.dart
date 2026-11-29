import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/theme.dart';
import '../widgets/app_header.dart';
import 'auth_page.dart';
import 'book_order_page.dart';

class BookOrdersGate extends StatelessWidget {
  const BookOrdersGate({super.key});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<AuthState>(
      stream: Supabase.instance.client.auth.onAuthStateChange,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            backgroundColor: K.night,
            body: Center(child: CircularProgressIndicator(color: K.gold)),
          );
        }
        if (Supabase.instance.client.auth.currentSession != null) {
          return const MesBookOrdersPage();
        }
        return const AuthPage();
      },
    );
  }
}

/// Espace client : toutes les commandes de livres et leurs téléchargements.
class MesBookOrdersPage extends StatefulWidget {
  const MesBookOrdersPage({super.key});

  @override
  State<MesBookOrdersPage> createState() => _MesBookOrdersPageState();
}

class _MesBookOrdersPageState extends State<MesBookOrdersPage> {
  List<Map<String, dynamic>> _commandes = const <Map<String, dynamic>>[];
  bool _chargement = true;
  String? _erreur;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    final utilisateur = Supabase.instance.client.auth.currentUser;
    if (utilisateur == null) {
      setState(() {
        _chargement = false;
        _erreur = 'Connectez-vous pour retrouver vos achats.';
      });
      return;
    }
    try {
      final reponse = await Supabase.instance.client
          .from('book_orders')
          .select('id, order_id, offre, statut, metier_label, pays_label, montant_local, devise, created_at')
          .order('created_at', ascending: false);
      if (!mounted) return;
      setState(() {
        _commandes = (reponse as List<dynamic>)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(growable: false);
        _chargement = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _chargement = false;
        _erreur = 'Impossible de charger vos commandes.';
      });
    }
  }

  String _offre(String valeur) {
    switch (valeur) {
      case 'pack':
        return 'Pack complet — 3 produits';
      case 'livre':
        return 'Livre stratégique';
      case 'prompts':
        return 'Pack de prompts';
      case 'sheet':
        return 'Sheet de gestion';
      case 'site':
        return 'Site vitrine';
      default:
        return valeur;
    }
  }

  @override
  Widget build(BuildContext context) {
    final connecte = Supabase.instance.client.auth.currentUser != null;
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
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          const Text(
                            'Mon espace',
                            style: TextStyle(color: K.sand, fontSize: 28, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 6),
                          const Text(
                            'Retrouvez vos achats et téléchargez chaque produit séparément.',
                            style: TextStyle(color: K.mist, fontSize: 13),
                          ),
                          const SizedBox(height: 22),
                          if (!connecte)
                            GlassCard(
                              child: Column(
                                children: <Widget>[
                                  const Text(
                                    'Connectez-vous pour retrouver vos achats.',
                                    style: TextStyle(color: K.mist),
                                  ),
                                  TextButton(
                                    onPressed: () => Navigator.pushNamed(context, '/auth'),
                                    child: const Text('Se connecter', style: TextStyle(color: K.gold)),
                                  ),
                                ],
                              ),
                            )
                          else if (_chargement)
                            const Center(
                              child: Padding(
                                padding: EdgeInsets.all(30),
                                child: CircularProgressIndicator(color: K.gold),
                              ),
                            )
                          else if (_erreur != null)
                            GlassCard(child: Text(_erreur!, style: const TextStyle(color: K.mist)))
                          else if (_commandes.isEmpty)
                            const GlassCard(
                              child: Text(
                                'Aucun achat pour le moment. Choisissez votre métier dans La Boutique.',
                                style: TextStyle(color: K.mist),
                              ),
                            )
                          else
                            for (final commande in _commandes)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 12),
                                child: GlassCard(
                                  child: InkWell(
                                    onTap: () => Navigator.push(
                                      context,
                                      MaterialPageRoute<void>(
                                        builder: (_) => BookOrderPage(orderId: '${commande['order_id']}'),
                                      ),
                                    ),
                                    child: Row(
                                      children: <Widget>[
                                        const Icon(Icons.receipt_long_rounded, color: K.gold),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: <Widget>[
                                              Text(
                                                _offre('${commande['offre']}'),
                                                style: const TextStyle(
                                                  color: K.sand,
                                                  fontWeight: FontWeight.w800,
                                                ),
                                              ),
                                              const SizedBox(height: 3),
                                              Text(
                                                '${commande['metier_label'] ?? ''} · ${commande['pays_label'] ?? ''}',
                                                style: const TextStyle(color: K.mist, fontSize: 11.5),
                                              ),
                                              const SizedBox(height: 3),
                                              Text(
                                                '${commande['statut'] ?? ''}',
                                                style: TextStyle(
                                                  color: commande['statut'] == 'LIVRE' ? K.success : K.gold,
                                                  fontSize: 10.5,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        const Icon(Icons.chevron_right_rounded, color: K.mist),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                          const SizedBox(height: 20),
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
}

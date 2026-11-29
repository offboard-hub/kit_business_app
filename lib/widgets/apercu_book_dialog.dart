import 'package:flutter/material.dart';

import '../core/theme.dart';
import '../services/api.dart';

/// Aperçu gratuit des 3 produits : sommaire, chapitre, prompts, dashboard.
class ApercuBookDialog extends StatefulWidget {
  const ApercuBookDialog({
    super.key,
    required this.metierCode,
    required this.metierLabel,
    required this.paysCode,
  });

  final String metierCode;
  final String metierLabel;
  final String paysCode;

  @override
  State<ApercuBookDialog> createState() => _ApercuBookDialogState();
}

class _ApercuBookDialogState extends State<ApercuBookDialog> {
  Map<String, dynamic>? _apercu;
  String? _erreur;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    try {
      final apercu = await ApiService.apercuBook(
        metierCode: widget.metierCode,
        paysCode: widget.paysCode,
      );
      if (!mounted) return;
      setState(() => _apercu = apercu);
    } catch (erreur) {
      if (!mounted) return;
      setState(() => _erreur = erreur is ApiException ? erreur.message : 'Aperçu indisponible.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680, maxHeight: 760),
        child: GlassCard(
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Icon(Icons.visibility_rounded, color: K.or, size: 20),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Aperçu gratuit — ${widget.metierLabel}',
                      style: const TextStyle(color: K.text, fontSize: 15, fontWeight: FontWeight.w900),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close_rounded, color: K.muted, size: 19),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (_erreur != null)
                Text(_erreur!, style: const TextStyle(color: K.muted, fontSize: 12))
              else if (_apercu == null)
                const Padding(
                  padding: EdgeInsets.all(30),
                  child: Center(child: CircularProgressIndicator(color: K.or)),
                )
              else
                Expanded(
                  child: DefaultTabController(
                    length: 3,
                    child: Column(
                      children: <Widget>[
                        const TabBar(
                          indicatorColor: K.or,
                          labelColor: K.or,
                          unselectedLabelColor: K.muted,
                          tabs: <Widget>[
                            Tab(text: 'Livre'),
                            Tab(text: 'Prompts'),
                            Tab(text: 'Sheet'),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Expanded(
                          child: TabBarView(
                            children: <Widget>[
                              _ongletLivre(),
                              _ongletPrompts(),
                              _ongletSheet(),
                            ],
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
    );
  }

  Widget _ongletLivre() {
    final livre = (_apercu?['livre'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final sommaire = (livre['sommaire'] as List<dynamic>? ?? const <dynamic>[]);
    final extrait = (livre['chapitre_extrait'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final sections = (extrait['sections'] as List<dynamic>? ?? const <dynamic>[]);
    final chiffres = (livre['chiffres_cles'] as List<dynamic>? ?? const <dynamic>[]);

    return ListView(
      padding: const EdgeInsets.only(bottom: 16),
      children: <Widget>[
        const Text('Sommaire complet', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        for (final ch in sommaire)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Text(
              '${(ch as Map)['numero']}. ${ch['titre']}',
              style: const TextStyle(color: K.text, fontSize: 11.5),
            ),
          ),
        const SizedBox(height: 14),
        Text(
          'Chapitre offert : ${extrait['titre'] ?? ''}',
          style: const TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        for (final s in sections)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text('${(s as Map)['sous_titre'] ?? ''}',
                    style: const TextStyle(color: K.text, fontSize: 11.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text('${s['texte'] ?? ''}', style: const TextStyle(color: K.muted, fontSize: 11, height: 1.5)),
              ],
            ),
          ),
        if (chiffres.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          const Text('3 chiffres clés', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
          for (final c in chiffres)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '${(c as Map)['valeur']} — ${c['libelle']} (${c['source']}, ${c['annee']})',
                style: const TextStyle(color: K.mist, fontSize: 10.5),
              ),
            ),
        ],
      ],
    );
  }

  Widget _ongletPrompts() {
    final prompts = (_apercu?['prompts'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final extraits = (prompts['extraits'] as List<dynamic>? ?? const <dynamic>[]);
    final titres = (prompts['titres'] as List<dynamic>? ?? const <dynamic>[]);

    return ListView(
      padding: const EdgeInsets.only(bottom: 16),
      children: <Widget>[
        const Text('3 prompts offerts', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
        for (final p in extraits)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: K.or.withValues(alpha: 0.05),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: K.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text('${(p as Map)['titre'] ?? ''}',
                      style: const TextStyle(color: K.text, fontSize: 11.5, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 3),
                  Text('${p['objectif'] ?? ''}', style: const TextStyle(color: K.muted, fontSize: 10.5)),
                  const SizedBox(height: 5),
                  Text('${p['prompt'] ?? ''}', style: const TextStyle(color: K.sand, fontSize: 10.5, height: 1.45)),
                ],
              ),
            ),
          ),
        const SizedBox(height: 12),
        const Text('Titres des 20 prompts', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        for (final titre in titres)
          Padding(
            padding: const EdgeInsets.only(bottom: 3),
            child: Text('• $titre', style: const TextStyle(color: K.mist, fontSize: 10.5)),
          ),
      ],
    );
  }

  Widget _ongletSheet() {
    final sheet = (_apercu?['sheet'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final onglet = (sheet['premier_onglet'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final colonnes = (onglet['colonnes'] as List<dynamic>? ?? const <dynamic>[]);
    final lignes = (onglet['lignes'] as List<dynamic>? ?? const <dynamic>[]);

    return ListView(
      padding: const EdgeInsets.only(bottom: 16),
      children: <Widget>[
        const Text('Aperçu du premier onglet', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text('${onglet['titre'] ?? ''} (${onglet['devise'] ?? ''})',
            style: const TextStyle(color: K.text, fontSize: 12, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Table(
          border: TableBorder.all(color: K.border, width: 0.5),
          children: <TableRow>[
            TableRow(
              decoration: BoxDecoration(color: K.or.withValues(alpha: 0.08)),
              children: <Widget>[
                for (final c in colonnes)
                  Padding(
                    padding: const EdgeInsets.all(5),
                    child: Text('$c', style: const TextStyle(color: K.or, fontSize: 9.5, fontWeight: FontWeight.w800)),
                  ),
              ],
            ),
            for (final l in lignes)
              TableRow(
                children: <Widget>[
                  for (final v in (l as List<dynamic>))
                    Padding(
                      padding: const EdgeInsets.all(5),
                      child: Text('$v', style: const TextStyle(color: K.mist, fontSize: 9.5)),
                    ),
                ],
              ),
          ],
        ),
        const SizedBox(height: 14),
        const Text('Tableau de bord', style: TextStyle(color: K.or, fontSize: 11, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text('${(sheet['dashboard'] as Map?)?['graphiques'] ?? ''}', style: const TextStyle(color: K.mist, fontSize: 10.5)),
        const SizedBox(height: 8),
        Text('${sheet['message'] ?? ''}', style: const TextStyle(color: K.faint, fontSize: 10)),
      ],
    );
  }
}

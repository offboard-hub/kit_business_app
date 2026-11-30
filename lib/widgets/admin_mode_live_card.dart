import 'package:flutter/material.dart';

import '../core/models.dart';
import '../core/theme.dart';
import '../services/api.dart';
import '../services/boutique_live_store.dart';

/// Carte administrateur : active/désactive le mode live de La Boutique.
/// Pendant le mode live, le Pack Complet est remisé de 5 à 10 % pendant 2 ou 3 h.
class AdminModeLiveCard extends StatefulWidget {
  const AdminModeLiveCard({super.key});

  @override
  State<AdminModeLiveCard> createState() => _AdminModeLiveCardState();
}

class _AdminModeLiveCardState extends State<AdminModeLiveCard> {
  EtatBoutiqueLive _etat = const EtatBoutiqueLive();
  bool _chargement = true;
  bool _envoi = false;
  int _remise = 5;
  int _heures = 3;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    final etat = await ApiService.etatBoutiqueLive();
    if (!mounted) return;
    setState(() {
      _etat = etat;
      _remise = etat.remisePct >= 5 ? etat.remisePct : 5;
      _chargement = false;
    });
  }

  Future<void> _appliquer({required bool actif}) async {
    setState(() => _envoi = true);
    try {
      final etat = await ApiService.reglerModeLive(
        actif: actif,
        remisePct: _remise,
        heures: _heures,
      );
      BoutiqueLiveStore.definir(etat);
      if (!mounted) return;
      setState(() {
        _etat = etat;
        _envoi = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            actif
                ? 'Mode live activé : Pack −$_remise % pendant $_heures h.'
                : 'Mode live désactivé.',
          ),
        ),
      );
    } catch (erreur) {
      if (!mounted) return;
      setState(() => _envoi = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(erreur is ApiException ? erreur.message : 'Réglage impossible.'),
          backgroundColor: K.danger,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final actif = _etat.actifMaintenant;
    return GlassCard(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: K.clay.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.sensors_rounded, color: K.clay, size: 19),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  'Mode live boutique',
                  style: TextStyle(color: K.sand, fontSize: 16, fontWeight: FontWeight.w900),
                ),
              ),
              if (actif)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: K.clay.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: K.clay.withValues(alpha: 0.5)),
                  ),
                  child: const Text(
                    'EN DIRECT',
                    style: TextStyle(
                      color: K.clay,
                      fontSize: 8.5,
                      fontWeight: FontWeight.w900,
                      letterSpacing: 0.8,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Pendant le live : le Pack Complet est remisé de 5 à 10 % pendant 2 à 3 heures. '
            'En tant qu\'administrateur, vous pouvez acheter en démonstration gratuite pour montrer '
            'le résultat ; les autres clients paient normalement.',
            style: const TextStyle(color: K.mist, fontSize: 12, height: 1.55),
          ),
          if (_chargement)
            const Padding(
              padding: EdgeInsets.only(top: 14),
              child: LinearProgressIndicator(color: K.or, backgroundColor: K.border),
            )
          else ...<Widget>[
            const SizedBox(height: 16),
            if (actif) ...<Widget>[
              Row(
                children: <Widget>[
                  const Icon(Icons.timer_rounded, color: K.or, size: 15),
                  const SizedBox(width: 6),
                  Text(
                    'Pack ${_etat.libelleRemise} · fin dans ${_etat.compteARebours}',
                    style: const TextStyle(color: K.text, fontSize: 12.5, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _envoi ? null : () => _appliquer(actif: false),
                  icon: const Icon(Icons.stop_circle_outlined, size: 17, color: K.danger),
                  label: const Text(
                    'Désactiver le mode live',
                    style: TextStyle(color: K.danger, fontWeight: FontWeight.w800),
                  ),
                  style: OutlinedButton.styleFrom(
                    side: BorderSide(color: K.danger.withValues(alpha: 0.5)),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                ),
              ),
            ] else ...<Widget>[
              Text(
                'Remise : $_remise %',
                style: const TextStyle(color: K.text, fontSize: 12.5, fontWeight: FontWeight.w700),
              ),
              Slider(
                value: _remise.toDouble(),
                min: 5,
                max: 10,
                divisions: 5,
                label: '$_remise %',
                activeColor: K.or,
                onChanged: _envoi ? null : (valeur) => setState(() => _remise = valeur.round()),
              ),
              const SizedBox(height: 4),
              Row(
                children: <Widget>[
                  const Text(
                    'Durée',
                    style: TextStyle(color: K.muted, fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(width: 10),
                  for (final heures in <int>[2, 3])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text('$heures h'),
                        selected: _heures == heures,
                        onSelected: _envoi ? null : (_) => setState(() => _heures = heures),
                        selectedColor: K.or.withValues(alpha: 0.2),
                        labelStyle: TextStyle(
                          color: _heures == heures ? K.or : K.muted,
                          fontSize: 11,
                        ),
                        side: BorderSide(color: _heures == heures ? K.or : K.border),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: OrButton(
                  label: 'Activer le mode live',
                  icone: Icons.sensors_rounded,
                  chargement: _envoi,
                  onPressed: _envoi ? null : () => _appliquer(actif: true),
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }
}

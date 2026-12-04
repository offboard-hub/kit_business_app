import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/theme.dart';
import '../widgets/app_header.dart';

/// Page de retour après paiement : vérifie la transaction côté serveur puis
/// affiche la livraison. Aucun PDF n'est exposé ici.
class DeliveryStatusPage extends StatefulWidget {
  const DeliveryStatusPage({
    super.key,
    required this.fonction,
    required this.token,
    required this.titre,
    required this.retour,
    this.sessionId,
  });

  final String fonction;
  final String token;
  final String titre;
  final String retour;
  final String? sessionId;

  @override
  State<DeliveryStatusPage> createState() => _DeliveryStatusPageState();
}

class _DeliveryStatusPageState extends State<DeliveryStatusPage> {
  bool _chargement = true;
  bool _succes = false;
  bool _paye = false;
  String _message = 'Vérification du paiement…';

  @override
  void initState() {
    super.initState();
    _verifier();
  }

  Future<void> _verifier() async {
    try {
      final reponse = await Supabase.instance.client.functions.invoke(
        widget.fonction,
        body: <String, dynamic>{
          'token': widget.token,
          if (widget.sessionId != null && widget.sessionId!.isNotEmpty)
            'session_id': widget.sessionId,
        },
      );
      final data = reponse.data is Map
          ? Map<String, dynamic>.from(reponse.data as Map)
          : <String, dynamic>{};
      if (!mounted) return;
      setState(() {
        _chargement = false;
        _paye = data['paid'] == true;
        _succes = data['success'] == true && data['email_envoye'] == true;
        _message =
            data['message']?.toString() ??
            (_succes
                ? 'Livraison envoyée par email.'
                : 'Paiement non confirmé.');
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _chargement = false;
        _message = 'Vérification impossible : $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: PatternBackground(
        child: SafeArea(
          child: Column(
            children: <Widget>[
              const AppHeader(),
              Expanded(
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 520),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Container(
                        padding: const EdgeInsets.all(24),
                        decoration: BoxDecoration(
                          color: K.surface.withValues(alpha: 0.82),
                          borderRadius: BorderRadius.circular(22),
                          border: Border.all(color: K.border),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            _chargement
                                ? const CircularProgressIndicator(color: K.or)
                                : Icon(
                                    _succes
                                        ? Icons.mark_email_read_rounded
                                        : _paye
                                        ? Icons.schedule_rounded
                                        : Icons.error_outline_rounded,
                                    size: 54,
                                    color: _succes
                                        ? K.emeraude
                                        : _paye
                                        ? K.or
                                        : K.danger,
                                  ),
                            const SizedBox(height: 16),
                            Text(
                              widget.titre,
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: K.text,
                                fontSize: 22,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.5,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              _message,
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: K.muted,
                                fontSize: 12,
                                height: 1.6,
                              ),
                            ),
                            if (!_chargement && !_succes) ...<Widget>[
                              const SizedBox(height: 18),
                              SizedBox(
                                width: 220,
                                child: OrButton(
                                  label: 'Réessayer',
                                  icone: Icons.refresh_rounded,
                                  plein: false,
                                  onPressed: () {
                                    setState(() {
                                      _chargement = true;
                                      _message = 'Vérification du paiement…';
                                    });
                                    _verifier();
                                  },
                                ),
                              ),
                            ],
                            const SizedBox(height: 12),
                            TextButton(
                              onPressed: () =>
                                  Navigator.pushNamedAndRemoveUntil(
                                    context,
                                    widget.retour,
                                    (route) => false,
                                  ),
                              child: const Text(
                                'Retour à la bibliothèque',
                                style: TextStyle(color: K.or, fontSize: 11.5),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';

import '../core/theme.dart';
import '../services/api.dart';

/// Carte administrateur : soumet le sitemap à Google Search Console.
class AdminSeoCard extends StatefulWidget {
  const AdminSeoCard({super.key});

  @override
  State<AdminSeoCard> createState() => _AdminSeoCardState();
}

class _AdminSeoCardState extends State<AdminSeoCard> {
  bool _envoi = false;
  String? _message;
  bool _succes = false;

  Future<void> _soumettre() async {
    setState(() {
      _envoi = true;
      _message = null;
    });
    try {
      final sitemap = await ApiService.soumettreSitemap();
      if (!mounted) return;
      setState(() {
        _envoi = false;
        _succes = true;
        _message = 'Sitemap soumis à Google : $sitemap';
      });
    } catch (erreur) {
      if (!mounted) return;
      setState(() {
        _envoi = false;
        _succes = false;
        _message = erreur is ApiException ? erreur.message : 'Soumission impossible.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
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
                  color: K.emeraude.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.travel_explore_rounded, color: K.emeraude, size: 19),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  'Indexation Google',
                  style: TextStyle(color: K.sand, fontSize: 16, fontWeight: FontWeight.w900),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            'Soumet le sitemap du site à Google Search Console. Le compte de service doit être '
            'autorisé sur la propriété (secret GSC_SERVICE_ACCOUNT_JSON).',
            style: TextStyle(color: K.mist, fontSize: 12, height: 1.55),
          ),
          if (_message != null) ...<Widget>[
            const SizedBox(height: 10),
            Text(
              _message!,
              style: TextStyle(
                color: _succes ? K.emeraude : K.danger,
                fontSize: 11.5,
                height: 1.45,
              ),
            ),
          ],
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: _envoi ? null : _soumettre,
              icon: Icon(
                Icons.cloud_upload_rounded,
                size: 17,
                color: _envoi ? K.muted : K.emeraude,
              ),
              label: Text(
                _envoi ? 'Soumission…' : 'Soumettre le sitemap à Google',
                style: TextStyle(
                  color: _envoi ? K.muted : K.emeraude,
                  fontWeight: FontWeight.w800,
                ),
              ),
              style: OutlinedButton.styleFrom(
                side: BorderSide(color: K.emeraude.withValues(alpha: 0.45)),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

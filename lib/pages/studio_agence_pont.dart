import 'package:flutter/material.dart';

import '../core/agence_web.dart';
import '../core/theme.dart';

/// Point de passage vers le nouveau site léger Studio Agence (HTML/CSS/JS).
/// Les anciennes routes /studio-live, /studio/regie et /live/... y redirigent.
class StudioAgencePont extends StatefulWidget {
  const StudioAgencePont({super.key});

  @override
  State<StudioAgencePont> createState() => _StudioAgencePontState();
}

class _StudioAgencePontState extends State<StudioAgencePont> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ouvrirStudioAgence();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: K.bg,
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const CircularProgressIndicator(color: K.emeraude),
              const SizedBox(height: 18),
              const Text(
                'Ouverture de Studio Agence…',
                style: TextStyle(
                  color: K.text,
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Les agents IA et l’automatisation pour votre entreprise.',
                textAlign: TextAlign.center,
                style: TextStyle(color: K.muted, fontSize: 12.5, height: 1.5),
              ),
              const SizedBox(height: 18),
              TextButton(
                onPressed: ouvrirStudioAgence,
                child: const Text(
                  'Ouvrir Studio Agence',
                  style: TextStyle(color: K.emeraudeDeep, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

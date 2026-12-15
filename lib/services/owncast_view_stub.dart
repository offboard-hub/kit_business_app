import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/links.dart';
import '../core/theme.dart';

/// Hors web, on propose d'ouvrir la diffusion dans le navigateur.
Widget lecteurOwncast({Key? key, String? url}) {
  final lien = (url ?? AppConfig.owncastUrl).replaceAll(RegExp(r'/+$'), '');
  return Container(
    key: key,
    decoration: BoxDecoration(
      color: K.bg,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: K.border),
    ),
    child: Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            const Icon(Icons.live_tv_rounded, color: K.faint, size: 34),
            const SizedBox(height: 10),
            const Text(
              'La diffusion en direct s\'ouvre dans le navigateur.',
              textAlign: TextAlign.center,
              style: TextStyle(color: K.muted, fontSize: 12.5),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: () => ouvrirLien(lien),
              child: const Text('Ouvrir le direct', style: TextStyle(color: K.or)),
            ),
          ],
        ),
      ),
    ),
  );
}

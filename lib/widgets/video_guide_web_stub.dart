import 'package:flutter/material.dart';

import '../core/links.dart';
import '../core/theme.dart';

/// Hors web : bouton pour ouvrir la vidéo dans le navigateur.
Widget lecteurVideo(String url, String poster) {
  final base = 'https://e-booklive.offboard-hub.com';
  final lien = url.startsWith('http') ? url : '$base/$url';
  return Container(
    color: K.surfaceDeep,
    child: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          const Icon(Icons.play_circle_fill_rounded, color: K.or, size: 48),
          const SizedBox(height: 10),
          TextButton(
            onPressed: () => ouvrirLien(lien),
            child: const Text(
              'Regarder la vidéo',
              style: TextStyle(color: K.or),
            ),
          ),
        ],
      ),
    ),
  );
}

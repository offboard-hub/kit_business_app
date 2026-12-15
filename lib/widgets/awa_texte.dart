import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_widget_from_html/flutter_widget_from_html.dart';

import '../core/links.dart';
import '../core/theme.dart';

final _escape = const HtmlEscape().convert;

final _inline = RegExp(
  r'''\*\*([^\n]+?)\*\*|\[([^\]\n]+)\]\((https?://[^\s()<>"]+)\)|(https?://[^\s<>"*]+)''',
  caseSensitive: false,
);

String _lien(String label, String url) {
  final u = Uri.tryParse(url);
  if (u == null ||
      !(u.isScheme('https') || u.isScheme('http')) ||
      u.host.isEmpty ||
      u.userInfo.isNotEmpty) {
    return _escape(label);
  }
  return '<a href="${_escape(u.toString())}">${_escape(label)}</a>';
}

/// Convertit le Markdown léger d'Awa (gras, liens, sauts de ligne) en HTML sûr.
String markdownVersHtml(String texte) => texte
    .replaceAll('\r\n', '\n')
    .splitMapJoin(
      _inline,
      onNonMatch: (s) => _escape(s).replaceAll('\n', '<br>'),
      onMatch: (m) {
        if (m[1] != null) return '<strong>${markdownVersHtml(m[1]!)}</strong>';
        if (m[2] != null) return _lien(m[2]!, m[3]!);
        final brut = m[4]!;
        final url = brut.replaceFirst(RegExp(r'[.,;:!?]+$'), '');
        return _lien(url, url) + _escape(brut.substring(url.length));
      },
    );

/// Réponse Awa : Markdown léger rendu, URLs cliquables, CTA éventuel.
class AwaTexte extends StatelessWidget {
  const AwaTexte(this.texte, {super.key, this.ctaUrl, this.couleur});

  final String texte;
  final String? ctaUrl;
  final Color? couleur;

  @override
  Widget build(BuildContext context) {
    final url = ctaUrl?.trim() ?? '';
    final html =
        markdownVersHtml(texte) +
        (url.isEmpty ? '' : '<br><br>${_lien('En savoir plus', url)}');
    return HtmlWidget(
      html,
      onTapUrl: (lien) async {
        await ouvrirLien(lien);
        return true;
      },
      textStyle: TextStyle(
        color: couleur ?? K.text,
        fontSize: 13.5,
        height: 1.6,
      ),
    );
  }
}

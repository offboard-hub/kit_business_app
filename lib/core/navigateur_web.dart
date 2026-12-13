import 'package:web/web.dart' as web;

String _sansHtml(String chemin) {
  final propre = chemin.replaceAll(RegExp(r'/+$'), '');
  return propre.endsWith('.html')
      ? propre.substring(0, propre.length - 5)
      : propre;
}

String? _canonical() {
  final lien = web.document.querySelector('link[rel="canonical"]');
  final href = lien?.getAttribute('href');
  if (href == null || href.isEmpty) return null;
  try {
    final chemin = _sansHtml(Uri.parse(href).path);
    return chemin.isEmpty ? null : chemin;
  } catch (_) {
    return null;
  }
}

String cheminNavigateur() {
  // Un lien de campagne (?utm, ?fbclid…) peut être réécrit par l'hébergeur :
  // le canonical de la page reste la source fiable du chemin demandé.
  if (web.window.location.search.isNotEmpty) {
    final canonique = _canonical();
    if (canonique != null && canonique != '/') return canonique;
  }
  final direct = _sansHtml(web.window.location.pathname);
  if (direct.isNotEmpty && direct != '/') return direct;
  final canonique = _canonical();
  if (canonique != null && canonique != '/') return canonique;
  return direct.isEmpty ? '/' : direct;
}

Uri uriNavigateur() => Uri.parse(web.window.location.href);

import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:web/web.dart' as web;

import 'countries.dart';

/// Devine le pays à partir du fuseau horaire puis de la locale du navigateur.
/// Retourne un code ISO connu, ou null si la détection n'est pas fiable.
String? detecterCodePays() {
  try {
    final fuseau = _fuseauHoraire();
    final parFuseau = codeDepuisFuseau(fuseau);
    if (parFuseau != null) return parFuseau;

    final langues = <String>[
      web.window.navigator.language,
      ...web.window.navigator.languages.toDart.map((langue) => langue.toDart),
    ];
    for (final langue in langues) {
      final code = codeDepuisLocale(langue);
      if (code != null) return code;
    }
  } catch (_) {
    // Navigateur restrictif : on garde le pays par défaut.
  }
  return null;
}

String? _fuseauHoraire() {
  try {
    final valeur = globalContext['__EBOOKLIVE_TZ__'];
    if (valeur == null || valeur.isUndefinedOrNull) return null;
    return (valeur as JSString).toDart;
  } catch (_) {
    return null;
  }
}

/// Table volontairement limitée aux fuseaux non ambigus d'Afrique francophone
/// et de quelques grands marchés. Aucune supposition pour les fuseaux partagés.
const Map<String, String> _paysParFuseau = <String, String>{
  'Africa/Abidjan': 'CI',
  'Africa/Dakar': 'SN',
  'Africa/Ouagadougou': 'BF',
  'Africa/Bamako': 'ML',
  'Africa/Porto-Novo': 'BJ',
  'Africa/Lome': 'TG',
  'Africa/Niamey': 'NE',
  'Africa/Douala': 'CM',
  'Africa/Libreville': 'GA',
  'Africa/Brazzaville': 'CG',
  'Africa/Kinshasa': 'CD',
  'Africa/Conakry': 'GN',
  'Africa/Lagos': 'NG',
  'Africa/Accra': 'GH',
  'Africa/Freetown': 'SL',
  'Africa/Nairobi': 'KE',
  'Africa/Kampala': 'UG',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Kigali': 'RW',
  'Africa/Blantyre': 'MW',
  'Africa/Maputo': 'MZ',
  'Africa/Lusaka': 'ZM',
  'Africa/Casablanca': 'MA',
  'Africa/El_Aaiun': 'MA',
  'Asia/Calcutta': 'IN',
  'Asia/Kolkata': 'IN',
  'Europe/Paris': 'FR',
  'Europe/Brussels': 'BE',
  'Europe/Zurich': 'CH',
  'America/New_York': 'US',
  'America/Toronto': 'CA',
  'Asia/Dubai': 'AE',
  'Europe/London': 'GB',
};

String? codeDepuisFuseau(String? fuseau) {
  final propre = (fuseau ?? '').trim();
  if (propre.isEmpty) return null;
  final code = _paysParFuseau[propre];
  if (code == null) return null;
  final pays = paysParCode(code);
  return pays.code == code ? code : null;
}

/// Extrait la région d'une locale (`fr-CI` → `CI`) si c'est un pays connu.
String? codeDepuisLocale(String? locale) {
  final propre = (locale ?? '').trim();
  if (propre.isEmpty) return null;
  final morceaux = propre.split(RegExp(r'[-_]'));
  if (morceaux.length < 2) return null;
  final region = morceaux.last.toUpperCase();
  if (!RegExp(r'^[A-Z]{2}$').hasMatch(region)) return null;
  final pays = paysParCode(region);
  return pays.code == region ? region : null;
}

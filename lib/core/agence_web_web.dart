import 'package:web/web.dart' as web;

void ouvrirStudioAgence() {
  try {
    web.window.location.replace('/studio-agence');
  } catch (_) {}
}

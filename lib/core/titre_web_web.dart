import 'package:web/web.dart' as web;

void majTitreDocument(String titre) {
  try {
    web.document.title = titre;
  } catch (_) {}
}

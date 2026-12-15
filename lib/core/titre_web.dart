import 'titre_web_stub.dart'
    if (dart.library.html) 'titre_web_web.dart' as impl;

/// Met à jour le titre du document (web uniquement ; no-op ailleurs).
void majTitreDocument(String titre) => impl.majTitreDocument(titre);

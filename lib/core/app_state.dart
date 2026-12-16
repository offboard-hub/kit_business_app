import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';

import 'countries.dart';
import 'detection_pays.dart';
import 'pricing.dart';
import 'stockage_pays.dart';
import '../services/api.dart';

/// ============================================================================
///  ÉTAT GLOBAL PARTAGÉ
///  • CountryStore   : pays sélectionné (persisté localement), source unique de
///                     vérité pour la conversion des prix sur tout le site.
///  • AssistantState : conversation de l'assistant IA partagée entre la bulle
///                     flottante et la vue pleine page (on ne perd rien quand
///                     on passe de l'une à l'autre).
/// ============================================================================

class CountryStore {
  const CountryStore._();

  static final ValueNotifier<PaysMonde> pays = ValueNotifier<PaysMonde>(
    paysParDefaut,
  );

  static bool _initialise = false;

  /// Restaure le pays choisi lors de la dernière visite. À défaut, détecte
  /// automatiquement le pays du visiteur (locale du navigateur) et enregistre
  /// sa devise ; repli sur le Maroc si la détection échoue.
  static Future<void> initialiser() async {
    if (_initialise) return;
    _initialise = true;
    final code = await StockagePays.lire();
    if (code != null && code.isNotEmpty) {
      pays.value = paysParCode(code);
      return;
    }
    final detecte = detecterCodePays();
    if (detecte != null && detecte.isNotEmpty) {
      pays.value = paysParCode(detecte);
      unawaited(StockagePays.ecrire(pays.value.code));
    }
  }

  /// Change le pays et le mémorise.
  static void definir(PaysMonde nouveau) {
    if (nouveau.code == pays.value.code) return;
    pays.value = nouveau;
    unawaited(StockagePays.ecrire(nouveau.code));
  }

  /// Devis kit pour le pays courant.
  static DevisPrix devisKit(int prixXof) => Prix.devisKit(prixXof, pays.value);

  /// Devis Studio Agence pour le pays courant.
  static DevisPrix devisStudio() => Prix.devisStudio(pays.value);
}

/// Un message de la conversation de l'assistant.
class MessageAssistant {
  const MessageAssistant({
    required this.texte,
    required this.assistant,
    required this.date,
  });

  final String texte;
  final bool assistant;
  final DateTime date;
}

/// Conversation partagée avec l'assistant IA du site.
class AssistantState extends ChangeNotifier {
  AssistantState._();

  static final AssistantState instance = AssistantState._();

  final List<MessageAssistant> messages = <MessageAssistant>[
    MessageAssistant(
      texte:
          'Bonjour 👋 Je suis Awa, l\'assistante e-booklive. Je vous aide à choisir '
          'entre La Boutique et le Studio Agence, à comprendre les prix dans votre '
          'devise et à lancer vos agents IA. Que puis-je faire pour vous ?',
      assistant: true,
      date: DateTime.now(),
    ),
  ];

  final String conversationId = _identifiantConversation();

  static String _identifiantConversation() {
    final alea = Random.secure();
    final tampon = StringBuffer('web-');
    for (var i = 0; i < 16; i++) {
      tampon.write(alea.nextInt(256).toRadixString(16).padLeft(2, '0'));
    }
    return tampon.toString();
  }

  List<String> suggestions = const <String>[
    'Quel kit pour ma boutique en ligne ?',
    'Combien coûte le Studio Agence au Maroc ?',
    'Comment fonctionne le paiement SasPay ?',
    'Comment démarrer avec Studio Agence ?',
  ];

  String? cta;
  String? agentActif;
  bool chargement = false;
  bool _pleinEcran = false;

  String get nomAgent => switch (agentActif) {
    'librairie' => 'Awa · Conseillère',
    'carriere' => 'Awa · Coach',
    'business' => 'Awa · Business',
    'community' => 'Awa · Community Manager',
    'carnet' => 'Awa · Carnet',
    _ => 'Awa · Assistante e-booklive',
  };

  bool get pleinEcran => _pleinEcran;

  void ouvrirPleinEcran() {
    _pleinEcran = true;
    notifyListeners();
  }

  void quitterPleinEcran() {
    _pleinEcran = false;
    notifyListeners();
  }

  Future<void> envoyer(
    String texte, {
    String? agent,
    bool silencieux = false,
  }) async {
    final message = texte.trim();
    if ((message.isEmpty && !silencieux) || chargement) return;
    if (agent != null) agentActif = agent;

    if (!silencieux) {
      messages.add(
        MessageAssistant(
          texte: message,
          assistant: false,
          date: DateTime.now(),
        ),
      );
    }
    chargement = true;
    notifyListeners();

    try {
      final reponse = await ApiService.assistant(
        message: message,
        conversationId: conversationId,
        agent: agentActif,
      );
      messages.add(
        MessageAssistant(
          texte: reponse.reply,
          assistant: true,
          date: DateTime.now(),
        ),
      );
      if (reponse.suggestions.isNotEmpty) suggestions = reponse.suggestions;
      cta = reponse.ctaUrl;
    } catch (_) {
      messages.add(
        MessageAssistant(
          texte:
              'Je n\'arrive pas à répondre pour le moment. Vous pouvez ouvrir La '
              'Boutique ou le Studio Agence directement, ou nous écrire sur WhatsApp : '
              'nous répondons vite.',
          assistant: true,
          date: DateTime.now(),
        ),
      );
    } finally {
      chargement = false;
      notifyListeners();
    }
  }
}

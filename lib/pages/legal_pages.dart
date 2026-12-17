import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/theme.dart';
import '../widgets/logo_ebooklive.dart';

/// ============================================================================
///  PAGES LÉGALES ET FAQ — e-booklive
///  La Boutique (kits métiers) & Studio Agence (abonnement 10 USD / 30 jours).
///  Paiement SasPay (23 pays, devise locale) ou YouCan Pay (reste du monde).
/// ============================================================================
class PageTexteLegal extends StatelessWidget {
  const PageTexteLegal({super.key, required this.titre, required this.contenu});

  final String titre;
  final String contenu;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: K.night,
      appBar: AppBar(
        backgroundColor: K.night,
        title: Text(
          titre,
          style: const TextStyle(color: K.text, fontWeight: FontWeight.w800, fontSize: 16),
        ),
        iconTheme: const IconThemeData(color: K.muted),
        actions: const <Widget>[
          Padding(
            padding: EdgeInsets.only(right: 16),
            child: Center(child: LogoEbooklive(size: 26)),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(22, 18, 22, 60),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 760),
            child: Text(
              contenu,
              style: const TextStyle(color: K.sand, fontSize: 13.5, height: 1.75),
            ),
          ),
        ),
      ),
    );
  }
}

class CGVPage extends StatelessWidget {
  const CGVPage({super.key});

  @override
  Widget build(BuildContext context) {
    return PageTexteLegal(
      titre: 'Conditions Générales de Vente',
      contenu: '''
Dernière mise à jour : 16 décembre 2026

1. Objet
Les présentes Conditions Générales de Vente (CGV) régissent les relations entre e-booklive (édité par Offboard-Hub) et toute personne achetant un kit métier ou un service Studio Agence sur ${AppConfig.siteUrl}.

2. Produits et services
e-booklive propose deux univers distincts :
• La Boutique : des kits business numériques générés à la demande par intelligence artificielle — Livre stratégique 22 pages, Prompts IA + scripts WhatsApp et Pack complet (livre + prompts) — rédigés pour le métier déclaré par le client.
• Studio Agence : une agence d'agents IA et d'automatisation. Les agents (chatbot site web, Instagram DM & commentaires, WhatsApp commercial & support, prospection B2B par e-mail, cerveau d'entreprise RAG) sont configurés pour le compte du client, connectés à ses outils et à sa base de connaissances. Les clés API des fournisseurs restent la propriété du client (BYOK) et sont stockées côté serveur, jamais exposées au navigateur.

3. Prix et moyens de paiement
Les kits sont proposés à prix fixes : 3 000 / 5 000 / 7 000 FCFA (Prompts IA + scripts, Livre Stratégique, Pack Complet). Selon le pays :
• dans les pays couverts par SasPay, le débit est effectué dans la devise locale (montant FCFA inchangé) ;
• au Maroc, YouCan Pay facture en dirham entier : 49 / 79 / 119 DH ;
• en zone euro, YouCan Pay facture 4,90 / 7,90 / 11,90 € ; dans le reste du monde, 4,90 / 7,90 / 11,90 USD. La conversion locale est affichée à titre indicatif.

Les livres et CV Africa suivent la même logique de prix fixes : Ebook Africa 1 000 FCFA (19 DH au Maroc, 2,90 € en zone euro, 2,90 USD ailleurs) ; CV Africa 2 000 / 3 000 / 4 549 FCFA (39 / 59 / 89 DH au Maroc, 3,90 / 5,90 / 8,90 € ou USD) ; Ebook Maroc 39 DH (3,90 € en zone euro, 3,90 USD ailleurs hors SasPay).

Les packs Studio Agence sont proposés à titre indicatif en MAD par mois : Starter 390 MAD, Business 890 MAD, Scale 1 790 MAD (annuel −20 %), avec essai 7 jours. Le paiement est mensuel, sans reconduction automatique : le client choisit librement de renouveler. Les frais des fournisseurs tiers (Meta/Instagram, WhatsApp, modèles d'IA, e-mail, Google Places, Twilio, hébergement dédié le cas échéant) sont payés directement par le client sur ses propres comptes et ne sont pas inclus dans l'abonnement. Une mise en service ou un développement sur mesure peut être facturé sur devis.

Le paiement est exigible immédiatement. Selon le pays, il s'effectue via SasPay (mobile money ou carte) ou via YouCan Pay (carte bancaire et moyens internationaux). Aucune donnée bancaire ne transite par nos serveurs.

Pour les transactions traitées par YouCan Pay, les conditions de paiement du prestataire s'appliquent à la transaction.

4. Droit de rétractation et remboursement
S'agissant de contenus numériques fournis immédiatement ou de services personnalisés, le client renonce à son droit de rétractation dès la génération du kit ou le démarrage de la mise en service, sauf disposition légale impérative contraire. En cas d'échec technique empêchant la livraison ou l'activation, le paiement est remboursé ou une nouvelle exécution est proposée sans frais.

La politique de remboursement détaillée est disponible sur ${AppConfig.siteUrl}/remboursement. Pour toute demande : ${AppConfig.emailSupport}.

5. Livraison et mise en service
La livraison des kits est considérée effectuée dès l'envoi des liens par email (Resend) ; ils restent accessibles sur la page de confirmation.

Pour Studio Agence : après cadrage et réception des accès nécessaires, la mise en service est réalisée dans un délai indicatif de 48 heures ouvrées pour un premier agent sur un canal. Les délais peuvent dépendre de Meta, des fournisseurs d'IA et de la disponibilité des accès client. Le compte de démonstration ou d'essai peut être limité en volume ; les limites sont précisées dans l'offre ou le devis.

6. Obligations du client et usage acceptable
Le client s'engage à :
• disposer des droits sur les comptes, pages, numéros WhatsApp et données qu'il connecte ;
• respecter les conditions d'utilisation de Meta, WhatsApp, Instagram, Google, Resend et des fournisseurs d'IA ;
• ne pas utiliser les agents pour du spam, de la prospection non consentie, de la désinformation, du contenu illégal ou des pratiques trompeuses ;
• fournir une base de connaissances exacte et valider les réponses sensibles (prix, promesses, remboursements, données de santé, etc.) ;
• conserver la maîtrise de ses accès et révoquer les autorisations qu'il ne souhaite plus.

7. Intelligence artificielle et responsabilité
Les agents IA peuvent produire des réponses inexactes ou incomplètes. Le client reste responsable de ses contenus, de ses offres et de l'usage final des réponses. Studio Agence met en place des garde-fous (base de connaissances, règles, relais humain) sans garantir un résultat commercial ou l'absence totale d'erreur. Les réponses générées ne constituent pas un conseil juridique, médical ou financier.

La responsabilité d'e-booklive ne peut être engagée en cas d'interruption ou de modification par un fournisseur tiers (Meta, Instagram, WhatsApp, modèles d'IA, hébergeur, paiement), de suspension de compte client, ou d'utilisation non conforme. Sauf faute lourde ou disposition légale impérative, la responsabilité est limitée au montant de l'abonnement payé au titre de la période concernée.

8. Propriété intellectuelle
Le code, l'interface, les workflows, les playbooks, le logo et la marque e-booklive/Studio Agence restent la propriété de l'éditeur. Le client dispose d'un droit d'utilisation non exclusif des agents configurés et des contenus livrés pour son activité, pendant la durée de son abonnement. La revente en l'état des kits ou des agents est interdite sans accord écrit.

9. Données personnelles
Les traitements de données sont décrits dans la Politique de confidentialité disponible sur ${AppConfig.siteUrl}/confidentialite. Pour les clients branchements Meta/Instagram/WhatsApp, le client agit comme responsable de ses propres clients et garantit avoir informé les personnes concernées. Les demandes de suppression peuvent être adressées via ${AppConfig.siteUrl}/meta/data-deletion-instructions.

10. Droit applicable et litiges
Les présentes CGV sont soumises au droit marocain, sans préjudice des protections impératives dont le client consommateur pourrait bénéficier dans son pays. En cas de litige, une solution amiable sera recherchée avant toute action ; à défaut, les tribunaux compétents de Casablanca seront saisis, sous réserve des règles impératives applicables.

11. Contact
Assistance WhatsApp : ${AppConfig.lienWhatsAppAide}
Email : ${AppConfig.emailSupport}
''',
    );
  }
}

class MentionsLegalesPage extends StatelessWidget {
  const MentionsLegalesPage({super.key});

  @override
  Widget build(BuildContext context) {
    return PageTexteLegal(
      titre: 'Mentions Légales',
      contenu: '''
Dernière mise à jour : 16 décembre 2026

Éditeur du site
e-booklive / Offboard-Hub
Email : ${AppConfig.emailSupport}
Site web : ${AppConfig.siteUrl}
Responsable de publication : Fatima Touré

Hébergement et sous-traitants techniques
Le site est hébergé sur notre infrastructure dédiée (Contabo / Caddy). Les fonctions serveur, la base de données et l'authentification sont hébergées par Supabase. L'orchestration des workflows est assurée par n8n auto-hébergé. Les agents utilisent les API de Meta (Instagram, WhatsApp), DeepSeek et Google Gemini pour la compréhension et la génération de réponses, Resend pour les e-mails transactionnels, et les prestataires de paiement SasPay et YouCan Pay. Lorsque le client active la prospection B2B, Google Places et/ou Gmail peuvent être utilisés avec ses propres clés.

Paiements
Les paiements sont traités par SasPay (pays couverts, devise locale) et YouCan Pay (reste du monde : MAD au Maroc, USD ailleurs). Aucune donnée de carte bancaire n'est stockée sur nos serveurs.

Intelligence artificielle
Les contenus des kits et les réponses des agents sont générés ou assistés par des modèles d'intelligence artificielle (DeepSeek et Gemini). Les réponses peuvent contenir des erreurs ; le client doit vérifier les informations avant utilisation, notamment les prix, les mentions réglementaires et les engagements commerciaux.

Propriété intellectuelle
Les contenus générés (textes, livres, prompts, tableaux) sont produits pour le client. Le code, l'interface, les workflows, les playbooks, le logo et la marque e-booklive / Studio Agence restent la propriété de l'éditeur.

Données personnelles
Les données collectées (identité, email, téléphone, activité, comptes Instagram/WhatsApp connectés, messages échangés, leads, journaux techniques) servent uniquement à :
• fournir les kits et les services Studio Agence ;
• configurer et exploiter les agents IA pour le compte du client ;
• assurer le support, la sécurité et la prévention de la fraude ;
• répondre aux obligations légales et comptables.
Le détail des traitements, des durées de conservation et des droits est décrit dans la Politique de confidentialité : ${AppConfig.siteUrl}/confidentialite. Les demandes de suppression de données peuvent être faites via ${AppConfig.siteUrl}/meta/data-deletion-instructions.

Contact
WhatsApp : ${AppConfig.lienWhatsAppAide}
Email : ${AppConfig.emailSupport}
''',
    );
  }
}

class ConfidentialitePage extends StatelessWidget {
  const ConfidentialitePage({super.key});

  @override
  Widget build(BuildContext context) {
    return PageTexteLegal(
      titre: 'Politique de confidentialité',
      contenu: '''
Dernière mise à jour : 16 décembre 2026

1. Responsable du traitement
e-booklive est édité par Offboard-Hub, entreprise établie au Maroc. Pour toute question relative à vos données personnelles :
Email : ${AppConfig.emailSupport}
WhatsApp : ${AppConfig.lienWhatsAppAide}

2. Données que nous traitons
• Identité et contact : nom, entreprise, adresse email, numéro WhatsApp, pays, secteur, site web ;
• Comptes et canaux connectés : identifiants de compte Instagram Professionnel, nom d'utilisateur, identifiant de Page Facebook, identifiant de Business Portfolio, numéro WhatsApp Business, identifiant de compte publicitaire le cas échéant ;
• Contenus des échanges : messages privés (DM), commentaires publics, messages WhatsApp, e-mails, réponses générées par l'agent, résumés et leads associés ;
• Jetons d'accès (tokens) : tokens OAuth Meta/Instagram/WhatsApp, tokens des fournisseurs d'IA et d'e-mail lorsque le client les fournit (BYOK). Ils sont stockés côté serveur dans un espace cloisonné par client (multi-tenant) et ne sont jamais exposés au navigateur ;
• Base de connaissances : documents, tarifs, FAQ et procédures que le client choisit de fournir pour entraîner les réponses ;
• Données d'usage : nombre de conversations, messages, leads, dates de connexion, journaux techniques et adresse IP pour la sécurité ;
• Paiement : identifiant de transaction, montant, devise et statut. Aucune donnée de carte bancaire n'est stockée par e-booklive ;
• Cookies et stockage local : uniquement techniques (session, pays choisi, identifiant de session de démonstration).

3. Finalités et bases légales
• Exécution du contrat : créer le compte, générer et livrer les kits, configurer et exploiter les agents IA, connecter les comptes du client, fournir le support ;
• Intérêt légitime : sécurité, prévention de la fraude, amélioration du service, journalisation des erreurs ;
• Consentement : communications facultatives et connexion de comptes via OAuth (le client peut révoquer à tout moment) ;
• Obligation légale : conservation des justificatifs de paiement et réponse aux demandes des autorités.

4. Destinataires et sous-traitants
Les données sont traitées par :
• Meta Platforms (Instagram, WhatsApp, Facebook) — pour l'authentification OAuth, la réception des messages/commentaires et l'envoi des réponses ;
• Supabase — base de données, authentification et fonctions serveur ;
• notre hébergeur dédié (Contabo / Caddy) et n8n auto-hébergé — exécution des workflows ;
• DeepSeek et Google Gemini — génération des réponses des agents ;
• Resend — e-mails transactionnels (confirmation, alertes, suivi) ;
• YouCan Pay et SasPay — paiements ;
• Google Places et Gmail, Telegram, Twilio — uniquement si le client active ces canaux avec ses propres accès.
Ces prestataires n'utilisent vos données que pour fournir leurs services. e-booklive ne vend ni ne loue vos données.

5. Transferts internationaux
Certains prestataires peuvent traiter des données hors du Maroc (Union européenne, États-Unis, etc.). Ces transferts sont encadrés par les garanties contractuelles appropriées de ces prestataires (clauses contractuelles types, engagements de confidentialité).

6. Durées de conservation
• Compte et paramètres du client : pendant la relation contractuelle, puis 30 jours de sauvegarde ;
• Conversations, messages, commentaires et leads : 12 mois après le dernier échange, sauf obligation légale ou demande de suppression ;
• Jetons d'accès et identifiants de comptes connectés : jusqu'à leur révocation, leur remplacement ou la suppression du canal ; la suppression est immédiate dans notre base active ;
• Base de connaissances : jusqu'à sa suppression par le client ou la fin du contrat ;
• Journaux techniques et de sécurité : 6 mois maximum ;
• Justificatifs de paiement : durée légale applicable (généralement 10 ans) ;
• Données de démonstration : 30 jours.

7. Vos droits
Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation, d'opposition et de portabilité, ainsi que du droit de retirer votre consentement. Écrivez à ${AppConfig.emailSupport} ou sur WhatsApp ${AppConfig.lienWhatsAppAide}. Nous répondons dans un délai de 30 jours. Vous pouvez également saisir l'autorité de protection des données compétente (au Maroc, la CNDP).

8. Suppression des données et données Meta
• Instructions publiques : ${AppConfig.siteUrl}/meta/data-deletion-instructions
• Callback technique Meta : ${AppConfig.siteUrl}/meta/data-deletion — il génère un code de confirmation et révoque les canaux/tokens associés au compte Meta concerné.
• Statut d'une demande : ${AppConfig.siteUrl}/meta/data-deletion-status?code=VOTRE_CODE
• Vous pouvez aussi nous écrire à ${AppConfig.emailSupport} ou sur WhatsApp ${AppConfig.lienWhatsAppAide}. Nous supprimons les tokens, canaux, conversations et leads associés sous 30 jours et vous confirmons par e-mail.

9. Cookies et stockage local
Le site utilise uniquement des cookies et stockages techniques nécessaires (session, pays choisi, sécurité, session de démonstration). Aucun cookie publicitaire n'est déposé par e-booklive. Les prestataires de paiement et Meta peuvent déposer leurs propres cookies lors de leur utilisation.

10. Sécurité
Les accès sont protégés par authentification, les mots de passe sont chiffrés, les paiements sont traités par des prestataires certifiés, les jetons sont stockés côté serveur et les secrets ne sont jamais exposés au navigateur. Les accès aux données sont cloisonnés par client (tenant) et limités aux personnes habilitées.

11. Mineurs
Les services Studio Agence sont destinés à des professionnels et ne sont pas proposés aux personnes de moins de 18 ans.

12. Modifications
Cette politique peut être mise à jour pour refléter l'évolution des services ou des obligations légales. La date de dernière mise à jour figure en tête de page.

13. Contact
Email : ${AppConfig.emailSupport}
WhatsApp : ${AppConfig.lienWhatsAppAide}
''',
    );
  }
}

class RemboursementPage extends StatelessWidget {
  const RemboursementPage({super.key});

  @override
  Widget build(BuildContext context) {
    return PageTexteLegal(
      titre: 'Politique de remboursement',
      contenu: '''
Dernière mise à jour : 26 novembre 2026

1. Produits numériques
Les kits (Livre stratégique, Prompts IA + scripts WhatsApp, Pack complet) sont des contenus numériques générés à la demande et livrés immédiatement après le paiement. Conformément aux règles applicables aux contenus numériques fournis immédiatement, le client renonce à son droit de rétractation une fois le kit généré et les liens de livraison mis à disposition.

2. Cas de remboursement
Un remboursement peut être accordé si :
• le paiement a été débité mais le kit n'a pas été livré ;
• le contenu livré est corrompu ou techniquement inutilisable et ne peut pas être régénéré ;
• un doublon ou un débit non autorisé est constaté ;
• la loi applicable impose un remboursement.
Les demandes de changement d'avis après livraison ne sont pas remboursables, sauf geste commercial exceptionnel.

3. Studio Agence
Studio Agence est un service d'agents IA et d'automatisation, avec un essai de 7 jours et des packs mensuels sans reconduction automatique. Une demande de remboursement peut être étudiée si le service n'a jamais été activé, si la mise en service a échoué pour une cause technique de notre fait, ou en cas de défaillance technique empêchant l'utilisation. Les frais des fournisseurs tiers (Meta, IA, e-mail, Google, Twilio) sont payés directement par le client et ne sont pas remboursés par e-booklive. Après mise en service et utilisation, les sommes correspondant au service consommé ne sont pas remboursables, sous réserve des droits légaux.

4. Procédure
Écrivez à ${AppConfig.emailSupport} ou sur WhatsApp (${AppConfig.lienWhatsAppAide}) avec :
• l'email utilisé lors de l'achat ;
• la référence de commande ou l'identifiant de transaction ;
• le motif de la demande et, si possible, une capture du problème.
Nous accusons réception sous 2 jours ouvrés et répondons sous 14 jours. Un remboursement accepté est effectué sur le moyen de paiement d'origine, généralement sous 5 à 10 jours ouvrés selon le prestataire.

5. Paiements YouCan Pay et SasPay
Les remboursements sont traités via le prestataire ayant encaissé le paiement (YouCan Pay ou SasPay). Les délais bancaires peuvent s'ajouter à notre délai de traitement.

6. Contact
Email : ${AppConfig.emailSupport}
WhatsApp : ${AppConfig.lienWhatsAppAide}
''',
    );
  }
}

class ContactPage extends StatelessWidget {
  const ContactPage({super.key});

  @override
  Widget build(BuildContext context) {
    return PageTexteLegal(
      titre: 'Contact & assistance',
      contenu: '''
e-booklive — Offboard-Hub

Une question sur un kit, un paiement, le Studio Agence ou vos données ?
Notre équipe répond du lundi au vendredi, de 9 h à 18 h (GMT+1).

Email : ${AppConfig.emailSupport}
WhatsApp : ${AppConfig.lienWhatsAppAide}

Pour une demande de remboursement, indiquez l'email d'achat et la référence de commande.
Pour une question sur vos données personnelles, écrivez à ${AppConfig.emailSupport} avec l'objet « Données personnelles ».

Liens utiles :
• Conditions générales de vente : ${AppConfig.siteUrl}/cgv
• Politique de confidentialité : ${AppConfig.siteUrl}/confidentialite
• Politique de remboursement : ${AppConfig.siteUrl}/remboursement
• Mentions légales : ${AppConfig.siteUrl}/mentions-legales
''',
    );
  }
}

class FAQPage extends StatelessWidget {
  const FAQPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: K.night,
      appBar: AppBar(
        backgroundColor: K.night,
        title: const Text(
          'FAQ & Aide',
          style: TextStyle(color: K.text, fontWeight: FontWeight.w800, fontSize: 16),
        ),
        iconTheme: const IconThemeData(color: K.muted),
        actions: const <Widget>[
          Padding(
            padding: EdgeInsets.only(right: 16),
            child: Center(child: LogoEbooklive(size: 26)),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 40),
        children: const <Widget>[
          FAQItem(
            question: 'Comment fonctionne e-booklive ?',
            reponse:
                'e-booklive réunit deux univers. Dans La Boutique, vous choisissez votre métier (7 secteurs ou « Autre métier »), '
                'votre kit et votre pays : l\'IA rédige un livre stratégique et des prompts, envoyés immédiatement après paiement. '
                'Dans le Studio Agence, vous déployez des agents IA (chatbot site, cerveau d’entreprise, prospection B2B) pour automatiser vos ventes et votre support. Instagram et WhatsApp sont en liste d’attente VIP (validation Meta en cours, sans date promise).',
          ),
          FAQItem(
            question: 'Quels sont les prix des kits ?',
            reponse:
                'Prompts IA + scripts WhatsApp : 3 000 FCFA. Livre Stratégique 22 pages : 5 000 FCFA. '
                'Pack Complet : 7 000 FCFA (livre + prompts + scripts). Paiement unique, sans abonnement. '
                'Prix fixes : 49 / 79 / 119 DH au Maroc, 4,90 / 7,90 / 11,90 € en zone euro, 4,90 / 7,90 / 11,90 USD ailleurs ; FCFA inchangé dans les pays SasPay.',
          ),
          FAQItem(
            question: 'Combien coûte le Studio Agence ?',
            reponse:
                'Les forfaits Studio Agence sont Starter 390 MAD/mois, Business 890 MAD/mois et Scale 1 790 MAD/mois (annuel −20 %), avec un essai de 7 jours et sans reconduction automatique. '
                'Les frais des fournisseurs tiers (Meta, IA, e-mail, Google) sont payés directement par le client sur ses comptes.',
          ),
          FAQItem(
            question: 'Quels pays et quelles devises sont couverts ?',
            reponse:
                'Tous les pays du monde sont disponibles. 23 pays sont encaissés par SasPay dans leur devise locale '
                '(XOF, XAF, CDF, GNF, NGN, GHS, SLE, KES, UGX, TZS, RWF, MWK, MZN, ZMW, INR). '
                'Pour les autres pays, YouCan Pay facture en MAD au Maroc et en USD ailleurs, avec conversion locale indicative.',
          ),
          FAQItem(
            question: 'Comment payer depuis mon pays ?',
            reponse:
                'Sélectionnez votre pays : la route de paiement s\'affiche automatiquement. SasPay propose mobile money et carte dans les 23 pays concernés. '
                'YouCan Pay couvre le reste du monde par carte bancaire et moyens internationaux.',
          ),
          FAQItem(
            question: 'Quand vais-je recevoir mon kit ?',
            reponse:
                'Immédiatement après confirmation du paiement. La génération prend généralement moins de deux minutes. '
                'Les liens s\'affichent sur la page de confirmation et sont envoyés par email.',
          ),
          FAQItem(
            question: 'Puis-je télécharger le livre en PDF ?',
            reponse:
                'Oui. Le livre s\'ouvre dans votre navigateur avec un bouton « Télécharger en PDF » (ou « Imprimer » puis '
                '« Enregistrer au format PDF » sur téléphone). Les documents de votre base de connaissances Studio Agence restent accessibles dans votre espace.',
          ),
          FAQItem(
            question: 'Quels agents sont ouverts aujourd\'hui ?',
            reponse:
                'Trois agents sont ouverts immédiatement : le chatbot site web, le cerveau d\'entreprise (RAG + bot Telegram) et la prospection B2B (Google Places, Agent Reach, e-mails). '
                'Instagram et WhatsApp sont en liste d’attente VIP : validation Meta en cours, aucune date promise. Les 3 agents ouverts sont le chatbot site, le cerveau d’entreprise et la prospection B2B.',
          ),
          FAQItem(
            question: 'Comment fonctionne le chatbot site ?',
            reponse:
                'Après votre inscription, vous recevez un snippet <script> unique à coller sur votre site (Shopify, YouCan, WordPress…). '
                'Le widget répond 24h/24 en français ou en darija à partir de votre base de connaissances, capture les demandes et vous transmet les leads.',
          ),
          FAQItem(
            question: 'Comment obtenir de l\'aide ?',
            reponse:
                'Le plus rapide : le bouton « Aide WhatsApp » présent sur toutes les pages, ou l\'assistante Awa en bas à droite. '
                'Vous pouvez aussi écrire à contact@e-booklive.offboard-hub.com. Nous répondons sous 24 h.',
          ),
        ],
      ),
    );
  }
}

class FAQItem extends StatelessWidget {
  const FAQItem({super.key, required this.question, required this.reponse});

  final String question;
  final String reponse;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: K.surface.withValues(alpha: 0.72),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: K.border),
        ),
        clipBehavior: Clip.antiAlias,
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            iconColor: K.or,
            collapsedIconColor: K.muted,
            title: Text(
              question,
              style: const TextStyle(
                color: K.text,
                fontWeight: FontWeight.w700,
                fontSize: 13,
              ),
            ),
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                child: Text(
                  reponse,
                  style: const TextStyle(color: K.muted, height: 1.6, fontSize: 11.5),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

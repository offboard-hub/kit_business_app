# Checklist — Aujourd’hui (Vérification Business + App Review)

> Kit complet : [Kit-Verification-Business-App-Review-Studio-Agence.pdf](Kit-Verification-Business-App-Review-Studio-Agence.pdf)
> App : Agent-orchestre · `1701031764750885` · Config Unified Login : `2349136132540200`

## 1) Vérification Business — 15 min
- [ ] business.facebook.com → Paramètres → Informations sur l’entreprise (nom légal, adresse, téléphone, site, email pro).
- [ ] Paramètres → Comptes → Applications : **Agent-orchestre** rattachée au portfolio.
- [ ] Paramètres → Comptes → Pages / Comptes Instagram : Page + **@fadimatatoure351** présents.
- [ ] Paramètres → Utilisateurs → Utilisateurs système : **AWA-SYSTEM** avec accès app + actifs.
- [ ] Documents prêts : RC / modèle J, ICE, identifiant fiscal, patente, CNI, justificatif d’adresse (ou certificat auto-entrepreneur + CNI + justificatif d’adresse).
- [ ] **Sécurité → Centre de sécurité → Vérifier l’entreprise** → soumettre.
- [ ] Noter le n° de dossier + date.
- [ ] Si Meta demande un **code de vérification de domaine** : me l’envoyer (je l’ajoute au site/DNS).

## 2) App settings — 20 min
- [ ] App Domains : `e-booklive.offboard-hub.com`
- [ ] Privacy Policy : `https://e-booklive.offboard-hub.com/confidentialite`
- [ ] Terms : `https://e-booklive.offboard-hub.com/cgv`
- [ ] Data Deletion Callback : `https://e-booklive.offboard-hub.com/meta/data-deletion`
- [ ] Data Deletion Instructions : `https://e-booklive.offboard-hub.com/meta/data-deletion-instructions`
- [ ] Deauthorize Callback : `https://e-booklive.offboard-hub.com/meta/deauthorize`
- [ ] OAuth Redirect URI : `https://e-booklive.offboard-hub.com/meta/callback`
- [ ] Webhook : `https://e-booklive.offboard-hub.com/meta/webhook` + champs `messages, comments, mentions, messaging_postbacks, message_reactions`
- [ ] Config Unified Login : **Instagram Login Compatible**, permissions `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments` **uniquement** (retirer ads).
- [ ] App icon, catégorie Business, email de contact, App Mode (Développement pour la review).

## 3) Compte de test + essai réel — 25 min
- [ ] Créer un 2e compte Instagram **Professionnel** (ex. `@studioagence.test`).
- [ ] App → Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login → **Generate access tokens → Add account** : ajouter ce compte comme **Instagram Tester**.
- [ ] Accepter l’invitation : Instagram web → Paramètres → Permissions du site → Applications et sites web → Invitations de testeur.
- [ ] Tester depuis ce compte : DM à @fadimatatoure351 → réponse ; commentaire « Prix ? » → réponse.
- [ ] **WhatsApp** : envoyer « Bonjour, je voudrais des informations sur Studio Agence » au **+212 691 601 509** → réponse de Awa ; tester « Quels sont vos tarifs ? » et « Je veux parler à un humain ».
- [ ] Vérifier que la conversation/lead est bien enregistrée (je peux le vérifier pour toi).

## 4) Screencast — 30 min
- [ ] Suivre le script : `screencast-script.md` (2 min 45 + 1 min 20 WhatsApp).
- [ ] Montrer : consentement (3 permissions) → compte connecté → DM + réponse → commentaire + réponse → page de suppression ; puis vidéo WhatsApp (message entrant → réponse → humain).
- [ ] Voix anglaise si possible ; sinon français + sous-titres anglais.
- [ ] Aucun token / mot de passe / email visible à l’écran.

## 5) App Review — 20 min
- [ ] App Review → Permissions and Features → demander l’**Advanced Access** pour `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`.
- [ ] Coller les textes de justification : `reponses-app-review-en.md`.
- [ ] Coller les instructions réviseur (section 2.6 du kit + bloc WhatsApp) dans « Test instructions ».
- [ ] Permissions WhatsApp : `whatsapp_business_messaging` + `whatsapp_business_management` (justifications section 2.9 du kit).
- [ ] Joindre le screencast + identifiants du compte de test (uniquement dans le champ sécurisé).
- [ ] Soumettre ; conserver l’email/écran de confirmation.

## Après approbation
- [ ] Passer l’app en **Live**.
- [ ] Tester avec un compte Instagram **externe** via le lien client :
  `https://e-booklive.offboard-hub.com/meta/connect?mode=unified&tenant_slug=SON_TENANT&agent_key=instagram_dm`
- [ ] Puis préparer la review **WhatsApp** (`whatsapp_business_messaging`, `whatsapp_business_management`) + Embedded Signup/BYOK pour les clients.

## Liens utiles
- Page connexion : https://e-booklive.offboard-hub.com/studio-agence/meta.html
- Connexion démo App Review : `https://e-booklive.offboard-hub.com/meta/connect?mode=unified&tenant_slug=demo-app-review&agent_key=instagram_dm`
- État technique : https://e-booklive.offboard-hub.com/meta/status
- App Review : https://developers.facebook.com/apps/1701031764750885/app-review/permissions/
- Business Verification : https://business.facebook.com/settings/security

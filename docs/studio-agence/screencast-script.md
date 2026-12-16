# Script screencast — App Review Instagram (2 min 45)

**Objectif** : prouver l’usage réel de `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`.
**Préparation** : ordinateur sur `/studio-agence/meta.html` + téléphone (2e compte Instagram client) ou onglet Instagram web.
**Compte connecté** : @fadimatatoure351 — **Compte de test** : @studioagence.test (ou autre compte pro).
**Lien de connexion** : `https://e-booklive.offboard-hub.com/meta/connect?mode=unified&tenant_slug=demo-app-review&agent_key=instagram_dm`

| Temps | Écran | Voix off (anglais) |
|---|---|---|
| 0:00–0:20 | Site `/studio-agence` : hero, 5 agents, packs. | “Studio Agence is an AI agency. Businesses connect their Instagram professional account, and our agents answer customer DMs and comments, qualify leads and escalate to a human when needed.” |
| 0:20–0:50 | Ouvre le lien de connexion → login Instagram/Facebook → sélectionne le Business Portfolio et le compte Instagram → écran de consentement avec les 3 permissions. | “The business signs in with our Unified Login configuration, selects its business portfolio and Instagram professional account, and grants only the permissions needed: instagram_basic, instagram_manage_messages and instagram_manage_comments.” |
| 0:50–1:15 | Écran de succès `/studio-agence/meta.html` : « Instagram connecté — @fadimatatoure351 ». | “After authorization, the account is connected and subscribed to our webhooks. The business sees which account is connected; the access token stays server-side.” |
| 1:15–1:45 | Téléphone : DM « Bonjour, je voudrais commander 2 savons et une huile, livraison à Dakar ? » → réponse de l’agent. | “A customer sends a direct message. The webhook delivers it to our agent, which answers with the business’s own prices, delivery information and order steps. The conversation is stored in the client’s isolated workspace and a lead is created.” |
| 1:45–2:10 | Sur un post/Reel : commentaire « Prix ? » → réponse publique → invitation à passer en DM. | “When a customer comments on a post, the agent replies publicly briefly and invites them to continue in DM for personal details.” |
| 2:10–2:30 | Ouvre `/meta/data-deletion-instructions` puis `/confidentialite`. | “Users can request deletion from the instructions page or through Meta’s data deletion callback; tokens, channels and conversations are removed and a confirmation is provided.” |
| 2:30–2:45 | Retour page admin / site. | “The agent can hand over to a human at any time. No advertising, no data sale; only the permissions required to reply to the business’s own customers.” |

## À ne pas montrer
- Tokens, mots de passe, emails, identifiants de test.
- Le backend Supabase / n8n / secrets.

## Si tu parles français
Enregistre en français puis ajoute des sous-titres anglais (CapCut/YouTube) ; ou lis la voix off anglaise ci-dessus. Meta accepte le français, mais l’anglais réduit les allers-retours.

## Après enregistrement
1. Vérifie que les 3 permissions apparaissent bien sur l’écran de consentement.
2. Vérifie que la réponse DM et la réponse commentaire sont visibles.
3. Mets la vidéo sur un lien non listé (Loom/Drive/YouTube unlisted) ou téléverse-la dans l’App Review.
4. Ne diffuse jamais ce lien publiquement.


---

## Vidéo WhatsApp séparée (1 min 20)

**Numéro de démo** : +212 691 601 509 (e-booklive, vérifié, GREEN, LIVE).
**Préparation** : téléphone avec WhatsApp, conversation ouverte avec e-booklive.

| Temps | Écran | Voix off (anglais) |
|---|---|---|
| 0:00–0:15 | Conversation WhatsApp avec e-booklive +212 691 601 509. | “This is the WhatsApp channel of Studio Agence. The business line is +212 691 601 509.” |
| 0:15–0:40 | Envoie « Bonjour, je voudrais des informations sur Studio Agence » ; montre la réponse. | “A customer sends an inbound message. The webhook delivers it to our agent, which answers in French or Darija using the business’s own information.” |
| 0:40–1:00 | Envoie « Quels sont vos tarifs ? » puis « Je veux parler à un humain » ; montre les réponses. | “The agent answers pricing questions from the approved catalog and hands over to a human when the customer asks.” |
| 1:00–1:20 | Page de suppression / confidentialité, puis retour conversation. | “We reply only to inbound conversations, never send unsolicited bulk messages, honor opt-out requests and let users request data deletion.” |

Ne montre aucun token, aucun numéro d’un client réel, aucune donnée personnelle.

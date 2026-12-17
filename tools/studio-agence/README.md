# Studio Agence — e-booklive (AI Automation Agency)

Nouvelle stratégie (15/12/2026) : **Studio Agence** remplace l'ancien Studio Live.
Site vitrine léger (HTML/CSS/JS, sans Flutter) + Supabase multi-tenant + n8n + CrewAI + Meta WhatsApp + Resend.

## 1. URLs

| Élément | URL |
|---|---|
| Site Studio Agence | https://e-booklive.offboard-hub.com/studio-agence |
| Ancien Studio Live | `/studio-live`, `/studio/regie`, `/live/...` → redirigés vers `/studio-agence` |
| n8n (workflows, interface + API) | https://live.e-booklive.offboard-hub.com/ |
| Webhook n8n de l'agent | `POST https://live.e-booklive.offboard-hub.com/webhook/agence-chat` (ou même-origine : `POST https://e-booklive.offboard-hub.com/n8n/webhook/agence-chat`) |
| WhatsApp d'aide | https://wa.me/212691601509 |

Identifiants n8n : voir `/opt/n8n/OWNER.txt` sur le serveur (compte `admin@e-booklive.offboard-hub.com`).

## 2. Architecture

```text
Visiteur / client
  ├─ /studio-agence (HTML/CSS/JS léger, catalogue + packs lus dans Supabase)
  │    ├─ formulaire  ──▶ Edge agence-lead ──▶ Supabase (tenant, agents, lead, abonnement essai)
  │    │                                      └─▶ Resend (confirmation client + alerte équipe)
  │    └─ démo Awa    ──▶ n8n /webhook/agence-chat ──▶ Edge agence-chat ──▶ DeepSeek → Gemini
  │                                                    └─▶ Supabase (conversations, messages, usage)
  ├─ WhatsApp Meta ──▶ relais /webhook/whatsapp ──▶ Awa Studio Agence (DeepSeek/Gemini)
  │                                            └─▶ agence_leads (questions / besoins d'aide)
  └─ Canaux clients (à connecter avec les APIs restantes)
       WhatsApp Cloud API, Instagram Graph, Telegram, Gmail/Resend, Google Places, Twilio
```

### Tables Supabase (migration `20260101003100_studio_agence.sql`)

| Table | Rôle |
|---|---|
| `agence_catalog` | 5 agents vendus (public read) |
| `agence_plans` | 3 packs : Essentiel 990, Pro 1 990, Agence 3 900 MAD/mois (public read) |
| `agence_tenants` | clients / espaces, `user_id`, plan, statut |
| `agence_agents` | agents activés par tenant (`agent_key`, `webhook_token`, `config`) |
| `agence_channels` | canaux + clés BYOK (service_role / RLS propriétaire) |
| `agence_knowledge` | base RAG (`embedding vector(768)`, prête pour pgvector) |
| `agence_conversations` / `agence_messages` | historique multi-canal |
| `agence_leads` | leads, questions, demandes d'aide |
| `agence_subscriptions` | essai / actif / paiements |
| `agence_usage` | comptage messages par agent |

Anciennes tables Studio Live : **archivées** en `legacy_studio_*`, `legacy_live_*`, `legacy_questions_sans_reponse` (données conservées, plus lues). Anciennes Edge Functions `studio-room`, `live-auto-chat`, `studio-relance`, `generate-live-guide` supprimées. Services Owncast/Jitsi désinstallés, Caddy nettoyé, anciens backups et `/opt/flutter` supprimés (~4 Go libérés). Relance Studio Live désactivée.

## 3. n8n

- Installé via npm (`n8n 1.123.x`), service `n8n.service`, base SQLite dans `/opt/n8n/.n8n`.
- Exposé sur `https://live.e-booklive.offboard-hub.com/` (sous-domaine `live` réaffecté après suppression d'Owncast) : interface, API et webhooks. Un proxy même-origine `/n8n/webhook/*` reste disponible pour le site.
- Workflow importé : **« Studio Agence — Agent IA multi-tenant (webhook) »** (ID `HpYtoPGDKM51fiie`).
  - `Webhook Agence` (`POST /webhook/agence-chat`, ou `/n8n/webhook/agence-chat` via le proxy) → `Agent multi-tenant` (HTTP vers Edge `agence-chat`) → `Réponse au client`.
  - Le webhook est public ; l'Edge `agence-chat` gère tenant, agent, contexte, IA, logs et rate/validation de base.
- Pour ajouter un canal (Telegram, Instagram, e-mail) : ajouter un workflow qui réutilise le même pattern `tenant_id → agent → Supabase → IA → réponse → agence_messages`.

### SMTP / Resend
- Les e-mails d'onboarding partent déjà via **Resend API** (`RESEND_API_KEY` dans les secrets Supabase).
- Pour n8n : créer une Credential **SMTP** avec `smtp.resend.com`, port `465`, SSL, user `resend`, mot de passe = clé Resend, expéditeur `bonjour@e-booklive.offboard-hub.com`.
- Domaine `e-booklive.offboard-hub.com` déjà vérifié chez Resend.

## 4. CrewAI

- Installé dans `/opt/studio-agence/crewai-venv` (CrewAI 1.15.52).
- Script : `/opt/studio-agence/crew_agents.py` (source : `tools/studio-agence/crew_agents.py`).
- 5 agents (chatbot site, Instagram, WhatsApp, prospection B2B, cerveau RAG) produisent un **playbook** Markdown dans `/opt/studio-agence/output/playbook_<agent>.md`.
- Exécution :
  ```bash
  cd /opt/studio-agence && set -a && . ./.env && set +a
  /opt/studio-agence/crewai-venv/bin/python /opt/studio-agence/crew_agents.py
  ```
- 5 playbooks générés (23/12/15 23:57) et importés dans `agence_knowledge` (source `crewai`, tenant `studio-agence`) : ils alimentent le RAG de l'agent de démo et des futurs agents.
- Les playbooks servent aussi de base aux system prompts n8n.

## 5. APIs restantes à connecter (BYOK client)

| Canal | Où |
|---|---|
| WhatsApp Cloud API | `.env` / `agence_channels` — `API_TOKEN_WHATSAPP`, `ID_WHATSAPP_NUMBER`, `WHATSAPP_APP_SECRET` (signature) |
| Instagram Graph API | Meta for Developers — token + IG Business ID |
| Telegram Bot | @BotFather — token |
| Gmail API | Google Cloud — OAuth ; ou Resend pour l'e-mail |
| Google Places API | Google Cloud — clé |
| Twilio | optionnel (BYOK WhatsApp) |

Ajouter les clés dans `.env` serveur + secrets Supabase + `agence_channels` (chiffrées côté serveur, jamais dans le front).

## 6. Points de vigilance

- `agence-lead` et `agence-chat` sont déployés `--no-verify-jwt` (publics) : validation et honeypot présents ; ajouter un rate-limit (Cloudflare/Caddy) avant une grosse campagne.
- Les signatures webhook Meta (`X-Hub-Signature-256`) ne sont pas encore imposées faute de `WHATSAPP_APP_SECRET` ; à activer dès que le secret est fourni.
- Paiement des packs non branché : l'onboarding crée un essai 7 jours ; brancher YouCan/SasPay sur `agence_subscriptions` ensuite.
- L'ancienne salle `bouk` reste archivée ; ne plus l'utiliser.


## 7. Meta / WhatsApp — état et génération de token

### État vérifié le 16/12/2026
- Token actuel : **AWA-SYSTEM** (System User), longueur 204, actif.
- Numéro : **+212 691-601509** (`1605348609317425`), `verified_name=e-booklive`, `quality_rating=GREEN`, `code_verification_status=VERIFIED`, `platform_type=CLOUD_API`, `account_mode=LIVE`.
- Webhook Meta : `GET https://relay.e-booklive.offboard-hub.com/webhook/whatsapp` → **200** avec le verify token actuel.
- Envoi réel testé (200) et réception testée (question journalisée dans `agence_leads`).
- `META_APP_ID` / `WHATSAPP_APP_SECRET` absents du `.env` serveur : impossible de lire `debug_token` (expiration/type) côté serveur ; à vérifier dans Meta Business Suite.

### Vérifier le token dans Meta
1. **Business Settings → Utilisateurs → Utilisateurs système** → `AWA-SYSTEM` → **Générer un token**.
2. Choisir l'app e-booklive, cocher `whatsapp_business_messaging` et `whatsapp_business_management`.
3. Vérifier **Expiration = Jamais** (sinon le token est temporaire : 24 h ou 60 jours).
4. Pour un token permanent : générer depuis l'utilisateur système avec « Jamais », pas depuis l'écran « API Setup » (token temporaire 24 h).
5. Vérifier que le compte WhatsApp Business `1605348609317425` est bien assigné à `AWA-SYSTEM`.

### Mettre à jour le token (sans le coller dans le chat)
```bash
# sur le serveur
nano /opt/e-booklive/.env     # remplacer API_TOKEN_WHATSAPP=EAA...
systemctl restart relay
python3 /tmp/meta_token_check.py   # ou tools/qa/meta_token_check.py
```
Puis vérifier : `/me`, le numéro, le webhook et un message test.

### App Secret (signature Meta)
Ajouter dans `/opt/e-booklive/.env` :
`WHATSAPP_APP_SECRET=...` (Meta for Developers → App → Paramètres de l'app → Basic → App Secret)
et dans l'unité `relay.service`, puis redémarrer. La vérification `X-Hub-Signature-256` sera activée dans le relais.


## 8. API Meta — OAuth, génération de token et webhook Instagram

### Page de connexion (à ouvrir une fois les identifiants ajoutés)
**https://e-booklive.offboard-hub.com/studio-agence/meta.html**

Deux flux déployés dans le relais (`relay-server.js`) :
- **Instagram Login (recommandé)** : `META_INSTAGRAM_APP_ID` + `META_INSTAGRAM_APP_SECRET` (Meta for Developers → Instagram → API setup with Instagram login).
- **Facebook Login (Page + Instagram)** : `META_APP_ID` + `META_APP_SECRET` (Page Facebook avec compte Instagram Professionnel lié).

Endpoints déployés (Caddy `/meta*` → relais 3001) :
| Usage | URL |
|---|---|
| OAuth Redirect URI | `https://e-booklive.offboard-hub.com/meta/callback` |
| Déconnexion (deauthorize) | `https://e-booklive.offboard-hub.com/meta/deauthorize` |
| Suppression de données (callback) | `https://e-booklive.offboard-hub.com/meta/data-deletion` |
| Instructions de suppression | `https://e-booklive.offboard-hub.com/meta/data-deletion-instructions` |
| Webhook Instagram | `https://e-booklive.offboard-hub.com/meta/webhook` |
| État de configuration | `https://e-booklive.offboard-hub.com/meta/status` |
| Page de connexion | `https://e-booklive.offboard-hub.com/studio-agence/meta.html` |
| App Domain | `e-booklive.offboard-hub.com` |
| Privacy / Terms | `/confidentialite` · `/cgv` |

Webhook : même **verify token** que WhatsApp (`WHATSAPP_VERIFY_TOKEN` de `relay.service`) ; champs `messages`, `comments`, `mentions`, `messaging_postbacks`, `message_reactions`.

Après autorisation :
- le token long-lived (~60 jours) est stocké dans `agence_channels` (`canal=instagram`, `config.provider=instagram_login`, `token_expires_at`) ;
- les DM et commentaires arrivent sur `/meta/webhook`, sont journalisés dans `agence_conversations`/`agence_messages` et reçoivent une réponse IA (Awa) ;
- la signature `X-Hub-Signature-256` est vérifiée dès que `META_APP_SECRET` ou `META_INSTAGRAM_APP_SECRET` est présent ;
- les demandes de suppression Meta sont tracées dans `agence_meta_deletions` (migration 032) et révoquent les canaux/tokens.

Prérequis : compte Instagram **Professionnel** (Business/Creator). En mode Développement, l’admin/testeur de l’app peut autoriser son compte ; pour des clients externes, Meta exige l’**App Review** de `instagram_business_manage_messages` et `instagram_business_manage_comments`.

Vérifications faites (16/12/2026 01:40) : identifiants Instagram Login branchés dans `/opt/e-booklive/.env` (`META_INSTAGRAM_APP_ID=1701031764750885`, secret présent) ; `/meta/status` → `instagram_login_configured: true` ; `/meta/connect?mode=instagram` redirige bien vers `www.instagram.com/oauth/authorize` via la page de login Instagram (`platform_app_id=1701031764750885`, scopes messages/comments/basic) ; page admin **200**, webhook GET **200**. Facebook Login reste non configuré (pas nécessaire pour ce flux).


## 9. Meta — pourquoi « page non active / non disponible » et comment finir

Vérifié le 16/12/2026 :
- `.env` local contient **uniquement** `META_INSTAGRAM_APP_ID=1701031764750885` + `META_INSTAGRAM_APP_SECRET` (pas de `config_id`, pas de token Instagram). Ces valeurs ont été poussées dans le `.env` serveur ; `META_APP_ID`/`META_APP_SECRET` sont mirrorés sur les mêmes valeurs pour le flux Facebook Login.
- L'app `1701031764750885` s'appelle **Agent-orchestre** : `GET /{app-id}/subscriptions` ne montre que `whatsapp_business_account` ; `GET /{app-id}/roles` montre 3 administrateurs (dont AWA-SYSTEM) et **aucun tester**.
- Les deux pages de login (Instagram Login et Facebook Login) s'ouvrent ; l'échec arrive **après** la connexion, avant notre callback (0 canal, aucun log). L'ancien flux `instagram.com/oauth/authorize` n'est plus le flux recommandé pour les apps récentes : Meta pousse **Instagram API with Unified Login** (Facebook Login for Business, `config_id`, Graph v27, Business Integration System User token).

### 2 causes probables (à vérifier dans le dashboard)
1. **App en mode Développement + compte Instagram non testeur** : l'admin de l'app doit ajouter le compte Instagram Professionnel comme **Instagram Tester** (Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login → Generate access tokens → Add account), puis accepter l'invitation dans Instagram web → Paramètres → Permissions du site → Applications et sites web → Invitations de testeur. Sinon Meta affiche « page non active / non disponible ».
2. **App récente : seul Unified Login est proposé** : l'ancien bouton Instagram Login échoue après login. Il faut créer une **configuration Facebook Login for Business** et récupérer son `config_id` (non secret) : Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login → Create new configuration → Use this configuration → Redirect URL `https://e-booklive.offboard-hub.com/meta/callback` → copier `config_id` → `META_CONFIG_ID=...` dans `/opt/e-booklive/.env` → `systemctl restart relay`.

Le relais supporte désormais les 3 modes : `unified`, `instagram`, `facebook` (`/meta/status` → `unified_login_configured`, `config_id_present`). Le bouton **Unified Login** de `/studio-agence/meta.html` renvoie 503 tant que `META_CONFIG_ID` est vide.

Si l'utilisatrice génère un token manuellement depuis **Generate access tokens**, le stocker côté serveur (ou le confier à l'admin) pour l'injecter dans `agence_channels` (`canal=instagram`) et tester.


## 10. Webhooks Meta configurés (16/12/2026)

Via l’API Graph (app `1701031764750885`), les abonnements sont maintenant :
| Objet | Callback | Champs | État |
|---|---|---|---|
| `instagram` | `https://e-booklive.offboard-hub.com/meta/webhook` | `messages`, `comments`, `mentions`, `messaging_postbacks`, `message_reactions` | actif |
| `whatsapp_business_account` | `https://relay.e-booklive.offboard-hub.com/webhook/whatsapp` | `messages`, alertes, qualité, sécurité… | actif |

Vérifications GET des deux callbacks : **200** avec le verify token du relais.
- Les messages WhatsApp arrivent désormais au **relais Studio Agence** (prompt Awa Studio Agence + journal `agence_leads`) et non plus à l’ancienne fonction Supabase.
- L’objet `instagram` étant accepté par l’app, le **produit Instagram est bien présent** : le blocage restant pour le token est le rôle **Instagram Tester** (à accepter) ou le `config_id` **Unified Login**.
- Les scopes Facebook Login ont été réduits aux permissions nécessaires (`instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `pages_show_list`, `pages_read_engagement`) pour éviter les permissions non disponibles.


## 11. Cause exacte de « page non disponible » + import manuel du token (16/12/2026)

- Diagnostic confirmé : l’app `Agent-orchestre` est une app **Facebook Login for Business** ; l’URL `dialog/oauth?...&scope=...` (bouton Facebook Login) ne peut pas se charger et Meta affiche « Cette page n’est malheureusement pas disponible ». Ce n’est ni le rôle Developer ni la vérification Business qui bloquent, mais l’absence de **`config_id`** (ou l’usage de `scope` au lieu de `config_id`).
- Solution 1 : **Unified Login** — créer la configuration dans le dashboard, récupérer `config_id`, le mettre dans `META_CONFIG_ID` dans `.env`, puis `systemctl restart relay` ; le bouton Unified Login fonctionne.
- Solution 2 : **token manuel** — Meta → Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login → **Generate access tokens** → Add account (inviter le compte IG comme **Instagram Tester**) → accepter l’invitation dans Instagram web → Generate token → copier le token → l’ajouter dans `.env` local sous `META_IG_TOKEN=EAA...` → lancer :
  ```bash
  python tools/qa/import_meta_token.py
  ```
  Le script détecte le type de token (BISU Unified Login ou Instagram Login), récupère le compte Instagram, l’enregistre dans `agence_channels` (tenant `studio-agence`, agent `instagram_dm`), abonne le compte aux webhooks et affiche le résultat sans jamais logger le token.
- Le token WhatsApp `AWA-SYSTEM` (système) a été inspecté : `expires_at: 0` (permanent), app `Agent-orchestre`, scopes WhatsApp uniquement ; il ne peut pas servir pour Instagram (`/me/accounts` vide).


## 12. Instagram connecté (16/12/2026 03:05)

- Alias trouvés dans le `.env` local : `META_TOKEN_ACCESS_INSTAGRAM` (token, 261 car.) et `META_ID_CONFIGURATION=2349136132540200` ; mappés en `META_IG_TOKEN` et `META_CONFIG_ID`, puis poussés (config_id) dans le `.env` serveur.
- `import_meta_token.py` a validé le token : **Business Integration System User token** (`unified_login`), compte Instagram **@fadimatatoure351** (`17841413578864428`), business `1246104021214726` ; compte abonné aux webhooks (`subscribe_ig=200`) ; canal enregistré dans `agence_channels` (statut actif).
- `/meta/status` → `instagram.connected: true`, `username: fadimatatoure351`, `provider: unified_login`, `subscribed: true`, `unified_login_configured: true`.
- OAuth **Unified Login** réparé avec `config_id=2349136132540200` : `/meta/connect?mode=unified` redirige vers `facebook.com/dialog/oauth?...config_id=...`.
- Webhook Instagram vérifié : signature invalide → 401 ; événement signé valide → 200, conversation créée, réponse IA tentée (échec uniquement car l’expéditeur de test était fictif).
- La page admin affiche « Instagram connecté — @fadimatatoure351 » ; le bouton Facebook Login incompatible a été retiré.
- Test restant : envoyer un vrai DM ou commentaire depuis un autre compte Instagram à @fadimatatoure351 et vérifier `agence_conversations`/`agence_messages`.


## 13. Kit Vérification Business & App Review (16/12/2026)

- Kit complet : `docs/studio-agence/Kit-Verification-Business-App-Review-Studio-Agence.pdf` (source HTML à côté), checklist `checklist-aujourdhui.md`, script screencast `screencast-script.md`, réponses EN `reponses-app-review-en.md`.
- Pages légales réécrites pour Studio Agence (agents IA, Instagram/Meta, suppressions, sous-traitants) : `/confidentialite`, `/cgv`, `/mentions-legales`, `/remboursement` ; build Flutter redéployé.
- Callback de suppression testé avec un `signed_request` valide : `POST /meta/data-deletion` → 200 avec code de confirmation ; enregistrement de test supprimé ensuite.
- Tenant de démo App Review créé : `demo-app-review` (agent `instagram_dm`) ; lien de connexion : `https://e-booklive.offboard-hub.com/meta/connect?mode=unified&tenant_slug=demo-app-review&agent_key=instagram_dm` (302 vérifié).
- Permissions à demander : `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments` (retirer les permissions publicitaires de la config Unified Login). App Domains, privacy, CGV, data deletion, webhook et redirect URI sont prêts à être collés.
- Reste côté utilisatrice : lancer la vérification Business (documents), ajouter App Domains/domaine, créer le compte Instagram test + tester, enregistrer le screencast et soumettre l’App Review.


## 14. WhatsApp dans l’App Review (16/12/2026)

- Kit mis à jour : section **2.9 WhatsApp** dans le PDF/HTML (permissions `whatsapp_business_messaging` + `whatsapp_business_management`, justifications EN/FR, réponses formulaire, script screencast 1 min 20, instructions réviseur, après-approbation Embedded Signup/BYOK).
- Fichiers mis à jour : `Kit-Verification-Business-App-Review-Studio-Agence.pdf`, `kit-verification-business-app-review.html`, `reponses-app-review-en.md`, `checklist-aujourdhui.md`, `screencast-script.md`.
- Numéro de démo WhatsApp : **+212 691 601 509** — e-booklive, vérifié, qualité GREEN, mode LIVE. Webhook actif vers le relais.
- Prompt WhatsApp complété : réponse uniquement aux messages entrants, pas de messages non sollicités, gestion STOP/opt-out, relais humain pour réclamations/remboursements/données personnelles.
- Permissions : `whatsapp_business_messaging` + `whatsapp_business_management` (même review ; Meta peut les traiter séparément) ; `business_management` seulement si Embedded Signup/Tech Provider. Pas de templates au lancement (conversations initiées par le client uniquement).
- Après approbation : statut Tech Provider + Embedded Signup ou BYOK pour les numéros clients ; modèles approuvés + opt-in si relances/campagnes.


## 15. Identité visuelle Studio Agence (16/12/2026)

- Logo : emblème « A » à **5 nœuds** (les 5 agents), or/émeraude, wordmark « Studio Agence » + « by e-booklive ».
- Fichiers : `web/studio-agence/brand/` — `studio-agence-logo-1mo.png` (1240×1240, **1 000 664 octets ≈ 1 Mo**, demandé), `studio-agence-appicon-1024.png` (icône app Meta 1024×1024, ~681 Ko), `studio-agence-logo-2048.png` (master), `studio-agence-mark.svg` (vecteur), `studio-agence-icon-192.png` (site), sources HTML `logo-full.html` / `logo-icon.html`.
- En ligne : `/studio-agence/brand/studio-agence-logo-1mo.png`, `/studio-agence/brand/studio-agence-appicon-1024.png` ; l’icône 192 remplace l’ancienne icône dans l’en-tête/pied du site Studio Agence et la page Meta.
- Pour Meta : App Dashboard → Settings → Basic → **App icon** = `studio-agence-appicon-1024.png`.
- Commit `logo`.


## 16. Accès n8n (16/12/2026)

- **URL unique : https://live.e-booklive.offboard-hub.com/** (l’ancienne URL `/n8n/` redirige désormais automatiquement en 302 vers cette page).
- Compte owner : `admin@e-booklive.offboard-hub.com` — mot de passe dans `/opt/n8n/OWNER.txt` sur le serveur.
- Vérifié : `POST /rest/login` → 200, cookie de session valide, `GET /rest/workflows` → 200 (workflow Studio Agence présent).
- En cas d’échec navigateur : ouvrir en navigation privée, saisir l’URL exacte `https://live.e-booklive.offboard-hub.com/` (sans `/n8n`), ou demander une réinitialisation du mot de passe owner.


## 17. Phase 1 / Phase 2 + Agent Reach (16/12/2026)

- **Audit `.env`** : DeepSeek, Gemini, OpenRouter, Supabase, Resend, Meta, WhatsApp, YouCan présents ; **Telegram invalide** (`TOKEN_BOT_TELEGRAM` = `the HTTP API:`) ; **Google Places en 403** (`APIPLACE-GOOGLE_MAPS`, à activer Places API (New) + facturation) ; OAuth Google présent (`ID_CLIENT_GOOGLE`/`ID_SECRET_CLIENT_GOOGLE` poussés serveur en `GOOGLE_OAUTH_CLIENT_ID/SECRET`) mais pas de redirect/tokens ; `JSON_GOOGLE=dans fichier` sans fichier ; Custom Search absent.
- **Agent Reach 1.6.2** installé pour `www-data` dans `/opt/agent-reach` (CLI `/opt/agent-reach/.local/bin/agent-reach`, HOME `/opt/agent-reach`), canaux par défaut : web, GitHub, YouTube, Bilibili, V2EX ; test `web search` OK.
- **Relais** : `POST /research` (header `x-research-key` = `RESEARCH_API_KEY`, allowlist, `execFile`, timeout 90 s) — testé 200, 401 sans clé.
- **n8n** : workflow `Studio Agence — Agent Recherche (Agent Reach)` ID `QIOWwkgwSpGJt0wY` ; webhook `POST /n8n/webhook/agence-recherche` testé 200.
- **Flags** : migration `20260101003300` ; `is_active=true` pour `chatbot_site`, `cerveau_entreprise`, `prospection_b2b` ; `false` pour `instagram_dm`, `whatsapp` (note « Activation sous 7 jours ») ; site : 3 cartes ouvertes + 2 « Bientôt disponible » ; formulaire sans les 2 agents ; `agence-lead` refuse la Phase 2 (400) et accepte la Phase 1 (200).
- **Plan complet** : `docs/studio-agence/plan-execution-2-phases.md` (audit, mapping tables, Edge functions, relais, n8n, frontend, tests, blocages, ordre J1–J5).
- **OpenRouter** : `deepseek/deepseek-chat` + `openai/gpt-oss-20b` (économiques) ; `google/gemini-3.5-flash` partiel ; `nvidia/nemotron-3.5-lightning:free` vide.


## 18. Audit complet + décor pro + corrections (16/12/2026 soir)

### Agents utilisés
- **qa-api** : audit technique complet (clés, services, n8n, Agent Reach, Supabase/RLS, webhooks, sécurité). Rapport : bloquants Google Places/OAuth, failles signature, données de test, etc.
- **qa-site** : audit QA du site (pages, mobile, liens, SEO, anciens restes).
- **studio-designer** : refonte du décor `/studio-agence` (hero cockpit « Régie Studio Agence », 5 cartes 3 actives/2 soon, section « Sous le capot », timeline, panneau « Bientôt », FAQ, CTA). Fichiers : `web/studio-agence/index.html` (50 550 o) + `styles.css` (91 083 o).

### Corrigé
- `/studio-agence/` (avec slash) sert désormais la bonne page (rewrite serveur) ; anciens `/studio-live.html`, `/studio-agence.html`, `/studio/regie.html` → 301 `/studio-agence`.
- Sécurité : signature **WhatsApp** `X-Hub-Signature-256` obligatoire (401 si invalide, 200 si valide) ; **secret webhook Telegram** (`TELEGRAM_WEBHOOK_SECRET`) + `setWebhook` avec `secret_token` (401 sans secret) ; `RESEARCH_API_KEY` sur `/research` ; OWNER/config n8n en 600 ; scripts QA ignorés.
- `agence-chat` filtre `is_active` ; agents Phase 1 ajoutés au tenant `studio-agence` ; test → `agent: chatbot_site`.
- **Telegram** : bot `@StudiaAgentIAMaroc_bot` validé (`getMe` ok), webhook actif, route `/telegram/webhook` + IA + lead.
- **Chatbot site** : `widget.js` public (Shadow DOM) + `widget_key`/snippet renvoyés par `agence-lead` + affichage du snippet après onboarding ; test widget réel OK (réponse DeepSeek).
- Accueil Flutter : suppression vitrine live / faux prix 10 USD/30 j ; nouveau visuel Studio Agence (3 agents ouverts + 2 soon) ; CTA et textes mis à jour ; guide/FAQ/Awa/assistant/header/paiement corrigés ; tests 55/55.
- SEO/statique : manifest, shell `/guide`, redirections, pluriels packs, features packs Phase 1.
- Données de test nettoyées (tenants 3, leads 1, conversations 2, usage 0).

### Reste / limites
- **Google Places** : 403 `PERMISSION_DENIED` — activer Places API (New) + facturation + restriction de clé.
- **Google OAuth** : client ID/secret OK mais pas de redirect/tokens ; `JSON_GOOGLE` invalide ; Gmail/Calendar/Sheets/Drive non branchés.
- **Meta** : Phase 2 masquée ; attendre accès Fatima’s Business → vérification → App Review.
- **J1 restant** : dashboard client, RAG vectoriel/chunks + upload PDF/Drive, workflow prospection Places, paiement/activation automatique, rate-limit Edge.
- Paiement packs toujours non branché (YouCan/SasPay).


### Derniers correctifs post-audit qa-site (16/12/2026 23:40)
- **Awa `/assistant`** : prompt backend réécrit (Studio Agence, packs 990/1 990/3 900 DH, 3 agents ouverts + 2 sous 7 jours, plus de régie/co-animateur/Jitsi/Livre Guide ; lien `/studio-agence`) ; fallbacks locaux corrigés ; `site-assistant` redéployé ; test réel → réponse 990/1 990/3 900 DH + lien Studio Agence.
- **Fallback `/guide`** : description « régie live » supprimée du générateur et de tous les shells HTML ; `/guide` live = 0 occurrence « régie live ».
- **SEO `/studio-agence`** : canonical, og:image 1200×630 (`brand/studio-agence-og.png`), twitter:card ; entrées `sitemap.xml` (studio-agence, cv-africa).
- **Redirections** : `/data-deletion-instructions` → `/meta/data-deletion-instructions` ; `/studio-agence/meta` → `/studio-agence/meta.html` ; `/studio-live.html`, `/studio-agence.html`, `/studio/regie.html` → `/studio-agence`.
- `manifest.json` : Paddle → YouCan Pay.
- Restent mineurs : titres runtime Flutter (map), mojibake `video_guide.dart:31` + CTA, code legacy Jitsi bundlé, `/meta/status` public, perf Flutter variable.


## 19. Google OAuth — refus « privacy policy /faq » (17/12/2026)

- Cause : l'URL des règles de confidentialité dans Google Cloud pointait sur `/faq` (page Flutter, peu de contenu indexable).
- Correctif : nouvelle page **statique complète** `web/confidentialite-static.html` servie sur **`/confidentialite`** (et `/privacy`) ; 17 Ko, HTML lisible par les robots, avec :
  - section **Google API Services / Limited Use** (FR + EN, phrase officielle Google) ;
  - tableau des données Gmail / Calendar / Sheets / Drive / Places, finalités, rétention, suppression, sous-traitants, droits, CNDP ;
  - suppression Meta/Google/WhatsApp, cookies, transferts, sécurité.
- Vérifié en ligne : `GET /confidentialite` → 200, 16 996 o, « Google API Services User Data Policy » ×5, « Limited Use » ×3.
- Dans Google Cloud → OAuth consent screen : **Privacy policy URL = https://e-booklive.offboard-hub.com/confidentialite** (remplacer `/faq`), homepage `/studio-agence`, App domain/Authorized domain `e-booklive.offboard-hub.com`, Terms `/cgv`, redirect URI `https://e-booklive.offboard-hub.com/google/callback` (route OAuth Google à déployer).
- Prochaine étape technique : route `/google/callback` + échange de tokens + stockage dans `agence_channels`.


## 20. Tarification 2026, paiements, abonnements, admin, Google, prix fixes (17/12/2026)

### Google (JSON trouvé + OAuth + Search Console)
- JSON trouvé : `C:\Users\USER\Downloads\client_secret_438386671039-...apps.googleusercontent.com.json` (projet `kit-business-perso`, client = `ID_CLIENT_GOOGLE`, secret = `ID_SECRET_CLIENT_GOOGLE`). Redirect URIs enregistrés : `https://e-booklive.offboard-hub.com` et `https://offboardind-hub.com` (pas de `/google/callback`).
- Flux OAuth ajouté au relais : `GET /google/oauth` (démarre, mode `home` par défaut = redirect URI enregistré ; `?mode=callback` pour `/google/callback`), `GET /google/callback` (échange code → jetons stockés dans `agence_channels` canal `google`, jamais exposés), `GET /google/status`, `GET /google/verify` (Gmail/Calendar/Drive/Search Console), `GET/POST /google/search-console` (liste les propriétés, soumet `sitemap.xml`).
- Caddy `/google*` → relais 3001 ; `server.js` intercepte `/?code=&state=` → `/google/callback`.
- Privacy : `/confidentialite` = page statique complète (`web/confidentialite-static.html`, 17 Ko, section Google API Services / Limited Use FR+EN, tableau Gmail/Calendar/Sheets/Drive/Places). Dans Google Cloud : Privacy policy URL = `https://e-booklive.offboard-hub.com/confidentialite` (remplacer `/faq`), homepage `/studio-agence`, domaine `e-booklive.offboard-hub.com`, redirect `https://e-booklive.offboard-hub.com` (déjà enregistré) ou ajouter `/google/callback`.
- Search Console : le domaine n'a pas de TXT Google (`seul tiktok-developers-site-verification` trouvé) → vérifier `e-booklive.offboard-hub.com` dans Search Console (DNS TXT ou balise meta) puis lancer `/google/search-console`. Sitemap : `https://e-booklive.offboard-hub.com/sitemap.xml` (studio-agence, cv-africa, confidentialite ajoutés) ; `robots.txt` contient `Sitemap:`.
- Scopes demandés : openid, email, profile, gmail.readonly, gmail.send, calendar.events, spreadsheets, drive.readonly, webmasters. Gmail = scopes restreints → vérification Google/vidéo possible ; en mode Testing, utiliser un test user.

### Tarification Studio Agence (table `pricing_plans`)
- Starter : 390 MAD / 25 000 FCFA / 39 EUR / 39 USD — 1 agent (Chatbot site ou Cerveau d'entreprise RAG), 1 500 messages/mois.
- Business : 890 MAD / 55 000 FCFA / 89 EUR / 89 USD — 3 agents Phase 1 (Web + RAG + Prospection B2B), 5 000 messages + 1 000 e-mails/mois.
- Scale : 1 790 MAD / 115 000 FCFA / 179 EUR / 179 USD — 3 agents multi-sites/équipes, 20 000 messages + 5 000 e-mails/mois.
- Annuel = 12 × mensuel × 0,80 : 3 744 / 8 544 / 17 184 MAD ; 240 000 / 528 000 / 1 104 000 FCFA ; 374,40 / 854,40 / 1 718,40 EUR-USD. Aucun agent Instagram/WhatsApp dans les forfaits.
- Site : switch Mensuel/Annuel (−20 %) + devises MAD/FCFA/EUR/USD, prix fixes sans conversion ; `FALLBACK_PLANS` = nouveaux forfaits. Liste d'attente VIP Meta (`waitlist_meta`, Edge `agence-waitlist`) sous la grille.
- `agence-checkout` (v4) : calcule côté serveur, admin bypass sécurisé (tenant.email admin + email, OU JWT is_admin), sinon YouCan (MAD/EUR/USD) ou SasPay (FCFA/XOF) + fallback ; abonnement pending ; retour `?paiement=ok&sub=`. YouCan hosted payment-form inutilisable pour ce compte → page embarquée `web/youcanpay.html` (yp.js) avec `retour`/`retour_ko` same-origin.
- Webhooks : YouCan signé testé (paid → active, +30/+365 j, montant/devise vérifiés, rejeu idempotent, failed) ; SasPay : 401 signatures vérifiés, chemin succès signé non testé (secret webhook indisponible en clair). Table `subscriptions` (RLS owner/admin), `waitlist_meta` (insert anon, lecture admin), `pricing_plans` (lecture anon active).
- Cron `agence-subscription-cron` (x-cron-key = RESEARCH_API_KEY/CRON_SECRET) : expire, met agents en pause (`abonnement_expire`), rappels Resend J-3 et J0 avec lien `?renouveler=` ; idempotent ; testé (2 expirations, 1 pause, 4 e-mails acceptés Resend, 2e passage = 0).
- `agence-chat` (v8) : prompt sur `pricing_plans`, retrait Instagram/WhatsApp des forfaits, blocage doux si abonnement expiré (admin/demo/essai autorisés), base et messages conservés.

### Admin
- Email admin `fadimatatoure351@gmail.com` (profiles.is_admin=true). `/admin` = `web/admin-dashboard.html` (cockpit pro, crème/émeraude/or) ; Edge `admin-stats` (JWT + is_admin OU email admin) : CA encaissé par devise, acheteurs uniques, commandes, abonnements, essais, leads, tenants, conversations, messages, waitlist, produits, pays, providers, derniers acheteurs/tenants/leads, filtres/recherche.
- Connexion : mot de passe Supabase OU **lien magique** (OTP `create_user:false`, bouton « Recevoir un lien magique », retour `#access_token` géré). Redirect URLs Auth ajoutées : `/admin`, `/studio-agence`, `/studio-agence/**`, `/mon-espace`, `/`, `http://localhost:3000/**`.
- Testé avec admin QA temporaire (supprimé) : login, KPI (715,88 MAD = 467,40 MAD + 25 USD, 5 acheteurs, 0 erreur), mobile 390 ; admin réel via action_link magique OK ; non-admin → 403 « Accès réservé ».
- Admin bypass agents : `besty` (email admin) + email admin ; formulaire avec email admin crée un tenant admin → checkout admin gratuit (vérifié lead→checkout admin:true, 0 MAD, +30 j) ; un tenant non-admin + email admin fourni → paiement normal (vérifié).

### Prix psychologiques fixes (Livre 48h, kits, CV)
- Table de correspondance dans `lib/core/pricing.dart` / `_shared/pricing.ts` : MA entier sans décimales, EUR/USD 2 décimales, FCFA inchangé ; YouCan reçoit exactement ces montants.
- Livre 48h : 19 DH / 2,90 € / 2,90 $ (1 000 FCFA). Ebook Maroc : 39 DH / 3,90 € / 3,90 $ (tunnel YouCan-only conservé ; FCFA affiché 2 378). Kits : 49/79/119 DH ; 4,90/7,90/11,90 EUR-USD. CV : 39/59/89 DH ; 3,90/5,90/8,90 EUR-USD.
- Vérifié en ligne : CV 39 DH, Ebook 48h 19 DH, plus de 39,36/19,68 DH ; tests Flutter 62/62 ; 65 assertions Node pricing.ts ; 76/76 tests unitaires forfaits ; appels YouCan réels (tokens non payés) MA/FR/US pour kits, CV, ebook 48h.
- Fallback YouCan ajouté à `ebook-africa-verify` et `cv-africa-verify` (livraison YouCan non payée refusée ; transaction payée simulée testée). Ebook Maroc SasPay conserve le comportement existant (39 MAD encaissé, 2 378 FCFA affiché).
- Flutter rebuild/déployé (main.dart.js 4 527 528 o) ; cache/preload serveur : HTML no-cache + `Link: preload main.dart.js`, main/boot 600 s, CanvasKit/assets 86400 immutable, studio-agence 3600 s.

### Photos, CV, chargement
- Section « En images — ne vous perdez pas » sur `/studio-agence` : 4 photos (Awa, packs, démo, liste d'attente VIP) dans `web/studio-agence/photos/`.
- CV : PDF multi-pages (pagination, en-tête compact, pied + numéro de page, contact sur 2 lignes, noms longs ajustés, compétences sur 2 colonnes), aperçu Flutter agrandi ; génération testée 200 avec contenu court et long (`cv-africa`).
- Chargement : landing statique instantanée, preload main.dart.js, cache assets ; le build Flutter reste ~4,5 Mo (première visite 10-25 s selon réseau).

### Limites / à finir
- Google : consentement utilisateur à donner via `/google/oauth` ; privacy URL à corriger dans Google Cloud ; domaine à vérifier dans Search Console ; scopes Gmail restreints → vérification Google possible.
- Search Console : vérification du domaine non faite (pas de TXT Google) ; après vérification, `/google/search-console` soumet le sitemap.
- SasPay : secret webhook (`SASPAY_WEBHOOK_SECRET`) absent → succès signé non testé ; tunnel YouCan non testé avec vrai paiement carte (page embarquée yp.js).
- Ancien Studio Live : fonctions legacy (create-youcan-checkout mode studio, paddle-webhook, verify-payment…) non fiables ; hors périmètre.
- Import builders YouCan hosted : si le compte YouCan configure success/error URLs, on pourra revenir au hosted ; actuellement page embarquée.


## 21. Search Console, suppression Studio Live, automatisation des 3 agents (17/12/2026)

### Google Search Console — FAIT
- Compte de service `e-booklive@kit-business-perso.iam.gserviceaccount.com` (secret Supabase `GOOGLE_SERVICE_ACCOUNT_JSON`) : accès `siteFullUser` à la propriété `https://e-booklive.offboard-hub.com/`.
- Edge `google-console` (protégée par `x-cron-key`) : actions `diagnose`, `verify-token`, `verify`, `submit`, `sitemaps`, `clean`, `places-test`.
- **Sitemap soumis le 17/12 01:45 UTC** : 17 URLs, `lastDownloaded` 01:45:47, **0 warning, 0 erreur** ; entrée erronée `/google/search-console` supprimée. Indexation Google en cours (délai habituel : quelques jours).
- OAuth Gmail/Calendar/Sheets/Drive : flux prêt (`/google/oauth`), statut `connected:false` tant que le propriétaire n'a pas cliqué (l'ancien `GOOGLE_REFRESH_TOKEN` Supabase est obsolète : client OAuth supprimé). Privacy URL Google Cloud : `/confidentialite`.
- Google Places : la clé API du `.env` (`API_PLACE-GOOGLE_MAPS`) reste en `PERMISSION_DENIED` (API/restriction), MAIS le **compte de service** appelle Places API (New) avec succès (test : 3 salons Rabat, HTTP 200). La prospection utilise donc le compte de service.
- SasPay : `SASPAY_API_KEY` et `SASPAY_WEBHOOK_SECRET` sont bien présents dans les secrets Supabase (valeurs masquées par l'API Management) ; webhook déployé v160 ; signatures invalides → 401 ; succès réel à valider au premier paiement (logique couverte par les tests unitaires).

### Ancien Studio Live — SUPPRIMÉ / FERMÉ
- Tables supprimées : `legacy_studio_*`, `legacy_live_*`, `legacy_questions_sans_reponse` (8 tables).
- Edge supprimées : `studio-room`, `studio-relance`, `generate-live-guide`, `live-auto-chat`, `create-paddle-checkout`, `paddle-webhook` (vérifié absentes de `functions list`).
- Fichiers supprimés : `lib/pages/studio_live_page.dart`, `studio_regie_page.dart`, `live_room_page.dart`, `lib/widgets/studio_bientot.dart`, `auth_essai_dialog.dart`, `web/studio-live.html`, `web/studio-agence.html`, `assets/splash/vendeuse-live.webp` ; branche Studio retirée de `paiement_en_attente_page.dart` ; tests Studio Live retirés.
- Anciennes URLs `/studio-live`, `/studio-live.html`, `/studio-agence.html`, `/studio/regie`, `/studio/regie.html`, `/live/*` → redirigées vers `/studio-agence` (serveur + Flutter). Sitemap ne contient plus ces URLs.
- Restent uniquement des helpers de compatibilité (`_shared/studio.ts`, branches studio dans `youcanpay-webhook`/`saspay-webhook`) sans UI ni données ; fonctions legacy hors périmètre.

### Automatisation des 3 agents Phase 1
- **Onboarding automatique** (`agence-lead`) : crée tenant + agents + lead + abonnement essai + snippet ; **amorce la base de connaissances** (fiche entreprise + scraping du site web fourni) ; génère `telegram_link_code` ; renvoie `espace_url`, `telegram_url`, `knowledge_added` ; e-mail de bienvenue avec snippet, lien Telegram et espace client.
- **Espace client** `/studio-agence/espace?key=WIDGET_KEY` (`web/studio-agence/espace.html` + Edge `agence-portal`) : abonnement, snippet à copier, lien Telegram, leads, connaissances, ajout de connaissances (texte ou URL scrapée), 60 documents max. Testé : 2 connaissances auto + ajout texte OK.
- **Chatbot site** : répond automatiquement via le tenant et ses connaissances ; testé avec un tenant QA : tarifs/horaires/adresse ajoutés → réponse correcte.
- **Cerveau d'entreprise (Telegram)** : `/start CODE` lie le chat au tenant (`agence_channels` canal telegram, `telegram_chat_id`) ; les messages suivants utilisent le RAG privé du tenant (14 connaissances max, 7 500 caractères) ; `/unlink` ; sinon Awa commerciale. Testé : liaison QA + réponse RAG.
- **Prospection B2B** (`agence-prospection`, `x-cron-key`) : pour chaque tenant `essai/actif` ayant l'agent prospection et un secteur : Google Places (compte de service) → prospects (`agence_prospects`), Agent Reach (enrichissement, actuellement rate-limité), extraction d'e-mails sur le site + pages contact/mentions, génération d'e-mail personnalisée (DeepSeek), brouillons pour essai / envoi Resend pour abonnement actif (max 5/run, reply-to client, mention STOP). Testé : 8 cliniques dentaires Rabat → 6 e-mails trouvés → 6 brouillons (`dry_run`) ; 0 e-mail réel envoyé pendant les tests.
- **Automatisation planifiée** : `agence-automation.timer` (08h, 14h, 20h) → `/opt/e-booklive/automation-cron.sh` exécute `agence-subscription-cron` (expiration + rappels J-3/J0) puis `agence-prospection` (max 5 envois/tenant/run). Testé manuellement : log `/var/log/agence-automation.log`, 0 erreur.
- **Admin** : `/admin` ; lien magique ou mot de passe ; bouton « Recevoir un lien magique » ; redirect URLs Auth configurées.
- Limites : pas encore d'upload PDF (texte/URL uniquement), Google OAuth multi-tenant Gmail/Calendar/Sheets/Drive pas encore branché (les e-mails partent de Resend avec reply-to client), Agent Reach rate-limité, e-mails uniquement si le prospect a un site avec e-mail public, Meta en attente App Review.


## 22. Phase 2 — durcissement, OpenRouter, décor CV & pré-lancement (17/12/2026)

### 22.1 Phase 2 sécurité / autonomie
- **Rate-limit Edge partagé** (migration `20260101004700` : table `edge_rate_limits` + RPC `consommer_quota`, service_role uniquement, purge 24 h) : `app-api` 240/5 min, `admin-tickets` 120/5 min, `devis-admin` 300/5 min, `app-source-upload` 30/h, `app-google-auth` 30/10 min par IP. Fail-open (une erreur de quota ne bloque jamais une commande). Testé : quota app → **429**, après reset → 200 ; quota admin → **429** ; RPC true/true/false.
- **Sessions admin durcies** : session en `sessionStorage` (fermeture d’onglet = déconnexion ; migration des anciennes sessions localStorage testée) + **verrouillage automatique après 20 min d’inactivité** sur `/admin`, `/admin/demandes`, `/admin/devis`, `/admin/tickets`. Toujours : magic link ou mot de passe Supabase + `profiles.is_admin` côté Edge. **MFA/TOTP et cookies HttpOnly restent en Phase 3** (risque résiduel documenté).
- **Export CSV des leads** dans `/app` (owner/admin) : `leads_export` (nom, email, téléphone, entreprise, besoin, statut, source, score, date), BOM UTF-8, séparateur `;`, téléchargement testé (1 lead QA, 198 o, en-tête + ligne OK), audit `export_leads`.

### 22.2 OpenRouter — secours économique de DeepSeek
- **Configuration** : secret `OPENROUTER_API_KEY` + `OPENROUTER_MODEL=openai/gpt-oss-20b` (modèle le moins cher fiable constaté ; `deepseek/deepseek-chat` et `google/gemini-3.5-flash` testés plus tôt ; pas de clé dans le code).
- **Helper `appelOpenRouter`** (`_shared/ia.ts`) : OpenAI-compatible, JSON mode avec repli sans `response_format` si le modèle refuse, retry 429/5xx, timeout 90 s. Testé depuis une Edge temporaire (supprimée) : **200 en 949 ms**, `{"ok":true,"service":"kit-business"}`.
- **Boutique Kit Business** (`_shared/kit-engine.ts`) : `DeepSeek → OpenRouter → Gemini` pour la stratégie ; `Gemini → DeepSeek → OpenRouter` pour le livre, les prompts et la feuille de calcul (DeepSeek ne répond plus → OpenRouter avant échec). `generate-kit` redéployé.
- **CV Africa** (`cv-africa`) : `DeepSeek → OpenRouter → Gemini → local` ; `moteur` peut valoir `openrouter` ; redéployé.
- **Awa boutique** (`_shared/assistant.ts`) : `DeepSeek → OpenRouter → Gemini → réponse de secours` ; `site-assistant`, `whatsapp-webhook`, `youtube-live-bot` redéployés. Test réel Awa après déploiement : **200**, réponse boutique correcte (DeepSeek reste primaire).
- **Non testé** : coupure réelle de DeepSeek en production (pour ne pas perturber le service) ; le helper OpenRouter et l’ordre des replis sont vérifiés par code + test Edge. Coût minimal : aucun kit complet régénéré, quelques appels courts.

### 22.3 CV — décor professionnel vérifié
- **Cause du rendu non pro** : l’ancien bandeau `VitrinePhoto` (image `assets/splash/vendeuse-live.webp` supprimée + copie « Ton CV avec photo… ») restait affiché au-dessus du nouveau hero, avec un fallback visuel qui chevauchait la page. **Supprimé** de `lib/pages/cv_africa_page.dart` ; l’image supprimée est nettoyée du dépôt ; plus aucune référence.
- **Coquilles statiques** : `/cv-africa` n’avait pas d’entrée de route (affichait la home) → ajoutée ; mention « 5 agents IA »/Instagram/WhatsApp remplacée par « 3 agents IA ouverts + liste d’attente VIP » ; meta description alignée ; **16 coquilles** publiques mises à jour (accueil, boutique, ebook, CV, guides, FAQ, légales…).
- **Rebuild Flutter** (182 s, `main.dart.js` 4,41 Mo) + déploiement `main.dart.js`, `flutter_bootstrap.js`, `flutter_service_worker.js`, `version.json`, manifests, coquilles. Vérifié : `/ebook-africa/cv` et `/cv-africa` → app Flutter, **0 erreur console**, **0 débordement** desktop 1366 et mobile 390, hero « Ton CV professionnel, prêt en 2 minutes » propre, formulaire + aperçu + paiement 39 DH visibles, ancienne copie absente. Captures : `pub/qa/cv-new-desktop.png`, `cv-new-mobile.png` (non versionnées).
- `/boutique`, `/agents-ia`, `/cv-africa`, `/ebook-africa/cv` : Flutter chargé, 0 ancien « 5 agents IA », 0 ancienne copie CV, 0 erreur.

### 22.4 Revue OpenRouter finale & go/no-go
- `openai/gpt-oss-20b` (revue finale courte) : **« OUI avec réserves »** ; risques : supervision/rate-limit (alertes), MFA admin + cookies HttpOnly, paiement/facturation réel. (Le modèle propose Stripe, hors périmètre : notre paiement est YouCan/SasPay.)
- **Verdict opérationnel** : **OUI pour recevoir des clients**, avec 3 réserves connues et acceptées : (1) **MFA/TOTP + cookies HttpOnly admin** pas encore en place (sessionStorage + idle 20 min + CSP + magic link/mot de passe en attendant) ; (2) **premier paiement carte réel** à encaisser pour valider définitivement YouCan/SasPay (flux, webhooks signés, montants et reçus testés ; aucun vrai encaissement carte effectué) ; (3) **Meta** : Instagram/WhatsApp en liste d’attente VIP (validation en cours, sans date), suppression = demande traitée manuellement, un utilisateur = un espace, facturation `/app` en lecture seule.
- **Coûts** : aucun abonnement Cal.com, OpenRouter `gpt-oss-20b` uniquement pour les revues/tests courts, aucun kit complet régénéré ; pas de recherche externe payante.
- **État final** : 3 tenants, 1 membre admin, 2 profils réels, 5 connaissances, 7 agents, catalogue 15, pricing 3 ; **0 ticket/réponse/source/lead/devis/RDV/outbox/audit/quota** ; 126 messages Awa existants conservés ; services et timers actifs.


## 23. Phase 3 — MFA TOTP + cookies HttpOnly admin, multi-clients, facturation self-service (17/12/2026)

### 23.1 Admin : cookies HttpOnly + MFA TOTP (le « planifié »)
- **Plus aucun token Supabase dans le navigateur admin** : le serveur Node (`/opt/e-booklive/server.js`) pose des cookies `__Host-el_at` (access, 1 h), `__Host-el_rt` (refresh, 7 j) et `__Host-el_mfa` (HMAC, 8 h) — `HttpOnly; Secure; SameSite=Strict; Path=/`. Le shim `web/admin/auth-shim.js` donne aux pages historiques une **fausse session** (`access_token:'cookie'`) et réécrit les appels Edge admin vers `/api/admin/<fn>` ; aucun JWT réel n’est accessible en JS.
- **Parcours** : `/admin` → gate serveur → `/admin/login` (mot de passe **ou** lien magique Supabase, redirige vers `/admin/login`) → `/admin/mfa` (QR + clé à scanner dans Google Authenticator/Authy, code 6 chiffres) → `/admin`. Verrouillage automatique après **20 min d’inactivité** (appelle `/api/admin/logout` puis `/admin/login`). Déconnexion = cookies effacés.
- **Gate serveur** : `/admin`, `/admin/demandes`, `/admin/devis`, `/admin/tickets` (+ fichiers `admin-*.html`) exigent cookies valides + cookie MFA signé ; sinon 302 `/admin/login` ou `/admin/mfa`. `/api/admin/*` : origine contrôlée, rate-limit mémoire (login 10/10 min, magic 10/10 min, MFA 8/10 min), MFA obligatoire pour le proxy, rafraîchissement automatique du token, retry unique si Edge renvoie 401.
- **Proxy allowlist** : `admin-stats` (GET+POST), `admin-demandes`, `admin-tickets`, `devis-admin`. Le reste des Edge admin n’est pas exposé par le proxy.
- **Secrets/QR hors dépôt** : `/opt/e-booklive/admin-auth.env` (640 root:www-data : URL Supabase, clés publishable/service, `ADMIN_TOTP_SECRET`, `ADMIN_MFA_SECRET`, `SITE_URL`) ; QR dans `/opt/e-booklive/admin-mfa-qr.png`. **Non versionnés** ; à sauvegarder.
- **Tests réels (admin QA temporaire supprimé)** : login 200 + cookies `__Host-el_at/rt` ; `status` → `mfa_required:true` ; `/admin` sans MFA → 302 `/admin/mfa` ; proxy sans MFA → 401 `{mfa:true}` ; mauvais code → 401 ; bon TOTP → cookie MFA + `/admin` 200 ; les 4 proxys → 200 ; logout → 302 `/admin/login` ; non-admin → 403 ; magic link `POST /api/admin/magic` → 200 ; session via jeton (simulation callback) → 200 ; UI Playwright : login → QR (424 px) → TOTP → dashboard + 4 pages **0 requête en erreur**, `localStorage` 0 jeton, session factice seulement, logout → login.
- **Runbook** : ouvrir `/admin`, se connecter, scanner le QR affiché sur `/admin/mfa` (ou saisir la clé), saisir le code. En cas de perte de l’application : se reconnecter et rescanner le QR (pas de contournement MFA). `ADMIN_TOTP_SECRET`/QR à sauvegarder dans un gestionnaire de mots de passe.
- **Résiduel connu** : les Edge admin acceptent encore un Bearer JWT direct (le jeton n’est plus accessible en JS ; un attaquant devrait déjà détenir un JWT admin) ; à supprimer/remplacer par un en-tête signé du proxy en Phase 4.

### 23.2 Multi-clients (« l’autre »)
- Un utilisateur peut être **membre actif de plusieurs espaces** : toutes les invitations en attente sont activées à la connexion ; `x-client-id` sélectionne l’espace, validé contre `members` (404 si non-membre) ; sans en-tête, premier espace. `app-api`, `client-byok` et `app-source-upload` appliquent le même contexte ; CORS autorise `x-client-id`.
- `/app` : sélecteur **« Espace actif »** quand `spaces.length > 1` (nom + rôle), mémorisé dans `sa_app_space`, rechargement ; `space` invalide → fallback propre. Invitation d’un utilisateur déjà membre d’un autre espace autorisée (plus de blocage « un utilisateur = un espace ») ; anti-doublon par espace.
- **Testé A/B/C** : B (owner de B) invité dans A → `spaces` = [B owner, A membre] ; actif B par défaut ; `x-client-id:A` → A (membre) ; `x-client-id:C` → **404** ; A→B → **404** ; sources A visibles en tant que membre ; BYOK B→B 200, B→A **403** (membre) ; UI : A affiché, options [B owner, A membre], switch → B mémorisé, **0 erreur**. Base nettoyée.

### 23.3 Facturation self-service (couvre aussi « l’autre »)
- `/app` → Facturation (owner) : **« Gérer mon abonnement »** — choix Starter/Business/Scale + mensuel/annuel (−20 %), bouton **Payer / renouveler**. `billing_checkout` (app-api) appelle **le même `agence-checkout`** que le site (aucune logique de paiement dupliquée, aucun prix en dur) : renvoie `checkout_url` YouCan/SasPay, crée un abonnement `pending`, audit `billing_checkout`.
- **Testé** : Starter mensuel MA → **390 MAD**, provider `youcan`, `checkout_url` `https://e-booklive.offboard-hub.com/youcanpay.html?token=…`, abonnement `pending`, audit ; UI : formulaire visible, offre préremplie, 0 erreur ; abonnement QA + audit + quota nettoyés. **Aucun paiement réel encaissé** : le test carte réel reste à faire par la cliente.
- Les webhooks existants (YouCan/SasPay) activent l’abonnement et les agents comme avant ; le parcours des 3 agents/paiements n’est pas modifié.

### 23.4 Revue OpenRouter & état
- `openai/gpt-oss-20b` (revue finale) : **« architecture solide »** ; risques résiduels : Edge admin acceptent encore un Bearer JWT direct ; facturation self-service (désormais livrée) ; paiement réel non testé. Coût minimal (quelques appels courts).
- **État final** : 3 tenants, 1 membre admin, 2 profils réels, 5 connaissances, 7 agents, catalogue 15, pricing 3 ; **0 ticket/réponse/source/lead/devis/RDV/souscription/outbox/audit/quota** ; services, timers et QR admin en place.
- **Reste** : test de paiement réel par la cliente (YouCan/SasPay, montant réel) ; Meta (liste d’attente VIP, validation en cours) ; suppression manuelle ; MFA recovery documentée ; en-tête signé proxy / suppression Bearer direct admin (Phase 4) ; rate-limit serveur en mémoire (reset au redémarrage).


## 24. Phase 4 — OpenRouter principal (modèles par fonctionnalité), mot de passe admin de secours, pipeline APK & mobile (17/12/2026)

### 24.1 OpenRouter devient l'API IA principale ; DeepSeek le secours
- **Routage par fonctionnalité** (`supabase/functions/_shared/ia.ts`) : `OPENROUTER_MODEL_<TACHE>` (ou `OPENROUTER_MODEL`) ; défauts : `openai/gpt-oss-20b` (chat, awa, cv, prospection, kit_strategie/prompts/sheet, video, telegram, whatsapp, instagram), `google/gemini-2.5-flash-lite` pour `kit_livre` (rédaction longue, moins chère que DeepSeek). Modèles testés en réel via OpenRouter (200) ; secrets posés : `OPENROUTER_MODEL_KIT_LIVRE`, `_CV`, `_AWA`, `_CHAT`, `_PROSPECTION`, `DEEPSEEK_MODEL=deepseek-chat`.
- **Chaîne** : OpenRouter (modèle de la tâche) → DeepSeek direct (clé BYOK si fournie, sinon plateforme, modèle `DEEPSEEK_MODEL_<TACHE>`/`DEEPSEEK_MODEL`) → Gemini → secours local. La clé BYOK DeepSeek n'est **jamais** envoyée à OpenRouter ; OpenRouter utilise la clé plateforme.
- **Couverture** : Kit Business (`_shared/kit-engine.ts` : stratégie, livre, prompts, sheet), CV (`cv-africa`), Awa boutique (`_shared/assistant.ts`), chat/agents (`agence-chat`), prospection (`agence-prospection`), relais (`relay-server.js` : chat, Telegram, WhatsApp, Instagram, cerveau, Awa ; endpoint custom BYOK toujours prioritaire). `video-agency-pipeline` hérite du routeur `ia.ts`.
- **Testé** : `agence-chat` studio → `moteur: "openrouter"` ; relais `/chat` → `provider: "openrouter"` ; Awa → 200. Prompts Awa/relais remis à jour : **3 agents ouverts**, Starter 390 / Business 890 / Scale 1 790 MAD/mois, Instagram/WhatsApp liste d'attente VIP sans date, catalogue Essentiel/Connecté/Sur mesure ; plus de « 5 agents », plus de 990/1 990/3 900, plus de « sous 7 jours » (relais testé : réponse correcte 390/890/1 790 + 3 agents).

### 24.2 Mot de passe admin de secours
- `/admin/login` → **« Mot de passe perdu / définir mon mot de passe »** : e-mail admin → code à 6 chiffres envoyé par Resend (dérivé HMAC, fenêtre 10 min, rate-limit 5/10 min) → nouveau mot de passe (10 caractères min) → `PUT` Supabase admin. La vérification TOTP reste obligatoire ensuite.
- Endpoints serveur : `POST /api/admin/password/code`, `POST /api/admin/password/reset` ; secrets `RESEND_API_KEY`, `ADMIN_PASSWORD_CODE_SECRET` dans `/opt/e-booklive/admin-auth.env` (hors dépôt).
- **Testé** (admin QA `delivered@resend.dev` supprimé) : code 200, mauvais code 401, mot de passe court 400, reset 200, login nouveau mot de passe 200 (cookies posés), ancien mot de passe 401 ; UI : panneau mot de passe oublié visible, 0 erreur.

### 24.3 Pipeline APK — cause et corrections
- **Cause de l'échec** : `flutter analyze` échouait sur 3 avertissements (import mort `vitrine_photo.dart` dans CV, widgets `_VitrineVendeuse` et `_PuceStatut` non référencés) ; tests/APK sautés. Corrigé à la racine (code mort supprimé, aucun `ignore`, aucun `--no-fatal-*`).
- **Workflow** : `gradle/actions/setup-gradle@v4` (cache), `--dart-define` explicites (SITE_URL, WHATSAPP_AIDE_NUMBER, SUPABASE_URL, SUPABASE_ANON_KEY), contrôle taille < 100 Mo, résumé ; `actions/*@v4`, Java 17, Flutter 3.47.9.
- **Config APK** : `AppConfig` accepte `SUPABASE_URL`/`SUPABASE_ANON_KEY` via dart-define (défauts production) ; manifest : `INTERNET` présente, `usesCleartextTraffic="false"`, label `e-booklive`.
- **Runs GitHub Actions** : run 66 (5237ba2) ✅ ; run 67 (f7685d3 : mobile + OpenRouter + mot de passe) ✅ ; **run 68 (ba6bee6 : contenus alignés) ✅ — artefact `ebooklive-apk` 29,57 Mo, non expiré**. Analyse, tests 60/60, compilation APK, taille et publication tous verts.

### 24.4 Mobile — CV / Ebook Maroc / Ebook Africa
- **Constat** : les routes existaient (`/ebook-maroc`, `/ebook-africa`, `/cv-africa`) et les tests widget passent ; le bug « il faut d'abord passer par la Boutique » venait probablement de : (a) APK pas reconstruit depuis l'échec CI, (b) course `Navigator.pop` (bottom sheet) + `pushNamedAndRemoveUntil` sur mobile, (c) absence de fallback de route initiale Android.
- **Corrections** : `_fermerEtAller` (ferme le menu mobile, attend 220 ms puis navigue) pour les 8 entrées du menu ; `_routeInitiale` lit `defaultRouteName` sur mobile ; rebuild web déployé ; routes directes mobile testées : `/ebook-maroc`, `/ebook-africa`, `/cv-africa` → Flutter chargé, 0 erreur, 0 débordement. Tests : « Ebook Maroc s'ouvre directement », « Ebook Africa… », « CV Africa se construit » ✅.
- **Cookies/mobile** : l'APK n'utilise pas les cookies HttpOnly admin (TOTP/admin = web seulement) ; l'auth app passe par le SDK Supabase (Bearer). Aucun `dart:html`/`window`/`localStorage` dans le code Flutter. `flutter_secure_storage` non ajouté (session Supabase gérée par le SDK) — durcissement possible Phase 5.
- **Paiement mobile** : ouvre le navigateur externe (YouCan/SasPay) puis revient via `ebooklive://mon-espace` ; `INTERNET` + URLs de production vérifiées.

### 24.5 Caddy & déploiement web
- Caddyfile : domaine, HTTPS auto, `encode zstd gzip`, reverse proxy `/google*`, `/meta*`, `/n8n*`, reste → Node 3000 (statique + `/api/admin`), **HSTS** `max-age=31536000; includeSubDomains`, `X-Content-Type-Options`, `Referrer-Policy`, `-Server`. `caddy validate` → **Valid configuration**, reload OK ; en-têtes vérifiés en ligne. Node sert les fichiers avec cache/no-cache et CSP ; `/api/admin` passe par Caddy → mêmes cookies `Secure`.
- **Script** `tools/cmds/deploy_web.sh` : `flutter analyze` + `flutter test` + build web + rsync + `caddy validate` + `caddy reload` + redémarrage services + contrôles HTTP ; secrets SSH via variables d'environnement/GitHub Secrets (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`), jamais dans le code.
- **Rappel** : `/opt/e-booklive/admin-auth.env` et `admin-mfa-qr.png` sont hors `/var/www` et ne sont pas écrasés par le déploiement web ; à sauvegarder.

### 24.6 Sécurité — vérifications
- **Secrets** : aucun secret réel dans les fichiers suivis (scan `sk-or-`, `sb_secret_`, `re_…`, clés privées, mots de passe) ; seuls exemples/placeholders et clé publishable publique. `.env`, `tools/qa/`, `admin-auth.env`, QR, codes et jetons QA sont hors dépôt (nettoyés).
- **RLS** : aucune table sensible sans RLS (`RLS_OFF = []`), migrations 037→047, base propre (3 tenants, 1 membre admin, 2 profils, 0 ticket/lead/audit/quota).
- **TOTP** : secret base32 dans env serveur (non chiffré au repos — secret d'infrastructure), QR/clé servis **après authentification** (nécessaire à l'enrôlement/récupération ; pas de contournement), fenêtre ±1, rate-limit 8/10 min, cookie MFA HMAC 8 h, pas de codes de secours (récupération = reconnexion + rescan du QR) → écarts assumés à documenter.
- **Cookies** : HttpOnly, Secure, SameSite=Strict, Path=/, durées 1 h/7 j/8 h, effacés au logout et au verrouillage 20 min.
- **Résiduel** : Edge admin acceptent encore un Bearer JWT direct (token inaccessible en JS ; à supprimer/remplacer par en-tête signé du proxy) ; CORS Edge public en `*` (pas de cookies sur les Edge, JWT en Authorization) ; rate-limit login/MFA en mémoire (reset au redémarrage) ; suppression manuelle ; Meta en attente ; paiement réel non encaissé ; `applicationId` `com.example.kit_business_app` et signature debug pour l'artefact de test → keystore release/Play à faire manuellement.
- **Paiements** : Paddle est legacy/hors périmètre ; les webhooks actifs YouCan Pay et SasPay vérifient les signatures et activent les abonnements (testés précédemment) ; SasPay succès réel à valider au premier paiement.
- **Flux** : admin web inscription/connexion → TOTP → code → admin → déconnexion testé ; achat self-service `/app` → `checkout_url` testé (Starter 390 MAD pending) ; encaissement réel + accès contenu final = test cliente.


### 24.7 Contenus alignés (tarifs / offres)
- Anciens tarifs et promesses retirés de l'app Flutter : `assistant_page` (dès 390 DH), `app_header` (menu Studio Agence → `_fermerEtAller`, plus de 990 DH), `guide_page`, `home_page`, `legal_pages` (CGV/FAQ) — forfaits **Starter 390 / Business 890 / Scale 1 790 MAD/mois (annuel −20 %)**, **3 agents ouverts**, Instagram/WhatsApp **liste d'attente VIP sans date**, plus de « 5 agents », « 990/1 990/3 900 », « sous 7 jours » ni « 48h ».
- `flutter analyze` : **No issues** ; `flutter test` : **60/60**.

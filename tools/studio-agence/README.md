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

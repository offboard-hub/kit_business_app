# Studio Agence — Plan d’exécution 2 phases (16/12/2026)

> Objectif : Phase 1 **ouverte et automatisée** (Chatbot site, Cerveau d’entreprise RAG/Telegram, Prospection B2B), Phase 2 **masquée 1–2 semaines** (Instagram, WhatsApp) en attendant la validation Meta. Aucune régression sur la Boutique/CV, Meta, WhatsApp et n8n.
>
> Ce document = audit réel + ce qui est **déjà fait** + plan **fichier par fichier** + blocages à lever.

---

## 1. Audit réel du `.env` (local) et du serveur

Clés présentes dans le `.env` local (53 clés) :

| Domaine | Variable(s) détectée(s) | État |
|---|---|---|
| IA | `DEEPSEEK_API_KEY`, `GEMINI_API`, `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL` | ✅ |
| Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_DB_PASSWORD`, `KEY_SUPABASE_ACCESS`… | ✅ |
| E-mail | `RESEND_API_KEY` | ✅ |
| Telegram | `TOKEN_BOT_TELEGRAM` | ❌ **valeur = `the HTTP API:` (13 car.) — ce n’est pas un token** ; `getMe` échoue. À remplacer par le vrai token @BotFather. |
| Google Places | `APIPLACE-GOOGLE_MAPS` (39 car., mappée serveur en `GOOGLE_PLACES_API_KEY`) | ⚠️ **403 PERMISSION_DENIED** « Permission denied on the service » → activer **Places API (New)** + facturation + restriction de clé. |
| Google OAuth | `ID_CLIENT_GOOGLE` (72 car.), `ID_SECRET_CLIENT_GOOGLE` (35 car.) → serveur `GOOGLE_OAUTH_CLIENT_ID/SECRET` | ⚠️ Pas de redirect URI, pas de tokens, aucun flux OAuth déployé. |
| Google JSON | `JSON_GOOGLE=dans fichier` | ❌ Aucun fichier trouvé ; à clarifier (service account ? chemin ?). |
| Custom Search | absent (`GOOGLE_CSE_ID`/`GOOGLE_CSE_KEY`) | ❌ Optionnel ; Places + Agent Reach suffisent pour démarrer. |
| Meta / Instagram | `META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, `META_ID_CONFIGURATION`, `META_TOKEN_ACCESS_INSTAGRAM`, `META_IG_TOKEN` | ✅ token importé, @fadimatatoure351 connecté — **Phase 2** |
| WhatsApp | `API_TOKEN_WHATSAPP`, `ID_WHATSAPP_NUMBER`, `ID_WHATSAPP_ADMIN`, `NUMBER_WATSAPP` | ✅ webhook relais — **Phase 2** |
| Paiement | `YOUCAN_*` (Boutique/CV) | ✅ Boutique ; pas encore branché sur les packs Studio Agence |
| Recherche | `RESEARCH_API_KEY` (ajouté serveur + local) | ✅ Agent Reach |
| Autres | `TIKTOK_*` (ancien), `serveur_secret_key`, `NOM_INSTANCE` | non concernés |

Serveur `/opt/e-booklive/.env` : Meta + WhatsApp + DeepSeek/Gemini/Resend/Supabase présents ; **Google Places/OAuth poussés** ce jour ; **Telegram volontairement non poussé** (valeur invalide) ; `RESEARCH_API_KEY` ajouté.

### Ce qui a été vérifié en réel
- **Agent Reach 1.6.2** installé sous `/opt/agent-reach/.local/bin/agent-reach` (utilisateur `www-data` du relais) + copie root ; `web search` testé → résultats Exa OK ; 5 canaux par défaut prêts (web, GitHub, YouTube, Bilibili, V2EX) ; canaux X/Reddit/LinkedIn/Instagram = login navigateur (optionnels, plus tard).
- **Endpoint relais** `POST /research` (clé `x-research-key`, allowlist, `execFile`, timeout 90 s) → `200` web search ; `401` sans clé ; testé.
- **n8n** : workflow **« Studio Agence — Agent Recherche (Agent Reach) »** (ID `QIOWwkgwSpGJt0wY`), webhook `POST /n8n/webhook/agence-recherche` → testé `200` avec résultats. Workflow chat existant conservé (`HpYtoPGDKM51fiie`).
- **Flags Phase 1/2** appliqués (migration `20260101003300`) : `chatbot_site`, `cerveau_entreprise`, `prospection_b2b` = `is_active true` ; `instagram_dm`, `whatsapp` = `is_active false` + note « Activation sous 7 jours ».
- **Site** : 3 cartes ouvertes + 2 cartes « Bientôt disponible » (boutons/achat/onboarding désactivés) ; formulaire sans les 2 agents ; `agence-lead` refuse un agent Phase 2 (**400**) et accepte un agent Phase 1 (**200**) ; testé.
- **OpenRouter** (modèles économiques) : `deepseek/deepseek-chat` + `openai/gpt-oss-20b` ont rendu un plan exploitable ; `google/gemini-3.5-flash` partiel ; `nvidia/nemotron-3.5-lightning:free` vide. Aucun modèle cher utilisé.

---

## 2. Ce qui est DÉJÀ fait aujourd’hui
- [x] Agent Reach installé, testé, relié au relais et à n8n.
- [x] Migration 033 + flags `is_active`/`phase`/`activation_note`.
- [x] Site : Phase 1 ouverte, Phase 2 « Bientôt disponible » ; options d’onboarding désactivées.
- [x] `agence-lead` : bloque la Phase 2, ne propose que les agents actifs ; e-mail/tenant/essai.
- [x] Relais : `/research` opérationnel + clé ; `RESEARCH_API_KEY`.
- [x] n8n : workflow Agent Reach actif + testé.
- [x] Audit `.env`, Google Places, Telegram, OAuth Google ; clés Google poussées serveur.
- [ ] Reste : dashboard client, snippet widget, RAG vectoriel, upload PDF/Drive, Telegram, Google OAuth (Gmail/Calendar/Sheets), prospection Places + Agent Reach, paiement/activation, tests complets.

---

## 3. Schéma cible (réutiliser l’existant `agence_*`)

Le prompt parle de `agents_catalog`, `tenants`, `tenant_credentials`, `knowledge_documents`, `usage_logs` : **on ne duplique pas**, on mappe sur les tables déjà en production et on ajoute des **vues de compatibilité** si besoin.

| Nom demandé | Table réelle | Ajouts prévus |
|---|---|---|
| `agents_catalog` | `agence_catalog` | `is_active` ✅, `phase` ✅, `activation_note` ✅, `widget_title`, `widget_greeting`, `widget_color` (migration 034) |
| `tenants` | `agence_tenants` | `snippet_key` unique, `onboarding_status`, `widget_enabled`, `meta_json` |
| `tenant_credentials` | `agence_channels` | déjà : `canal`, `config` (tokens BYOK), `statut`, `external_id` ; ajouter `token_expires_at`/`scopes` exploitable |
| `knowledge_documents` | `agence_knowledge` (+ nouvelle `agence_knowledge_chunks`) | `source_type` (pdf/texte/url/drive), `file_url`, `mime`, `statut`, `chunk_count` ; chunks avec `embedding vector(768)` + index HNSW + `match_knowledge_chunks()` |
| `usage_logs` | `agence_usage` | `channel`, `model`, `tokens_in/out`, `cost_usd`, `conversation_id` |
| — | nouvelles `agence_prospects`, `agence_research_queries`, `agence_telegram_links` | prospection B2B + Agent Reach + liaison Telegram (chat_id ↔ tenant) |
| RLS | policies `agence_*` existantes | `agence_possede_tenant()` partout ; service_role pour n8n/relais ; aucune lecture anon sauf catalogue/plans/widget public minimal |

### Migrations à créer
1. `20260101003400_agence_phase1_schema.sql` — snippet/clés widget, `onboarding_status` ; tables `agence_knowledge_chunks`, `agence_prospects`, `agence_research_queries`, `agence_telegram_links` ; colonnes usage ; index vectoriel + RPC `match_knowledge_chunks` ; RLS ; vues `agents_catalog`/`tenants`/`tenants_credentials`/`knowledge_documents`/`usage_logs` si on veut les noms du prompt.
2. `20260101003500_agence_google_oauth.sql` (si stockage dédié) ou réutilisation `agence_channels` avec `canal='gmail'|'google_calendar'|'google_sheets'|'google_drive'`.

---

## 4. Plan fichier par fichier

### 4.0 Décisions à valider (5 min)
- Paiement des packs Phase 1 : **YouCan Pay** (déjà là) ou **SasPay** ? Recommandation : YouCan pour l’international + lien SasPay pour le Maroc/Afrique ; activer automatiquement via webhook.
- Paiement à l’acte ou abonnement : l’essai 7 jours + pack mensuel ; le webhook active `agence_subscriptions` et `agence_tenants.statut='actif'`.
- Google OAuth : compte Google utilisé pour Gmail/Calendar/Sheets/Drive ; les clés OAuth existent mais il faut créer le **redirect URI** `https://e-booklive.offboard-hub.com/google/callback` et autoriser les scopes.
- Telegram : fournir un **vrai** token @BotFather.
- Google Places : activer **Places API (New)** et la facturation sur le projet Google (clé actuelle refusée).

### 4.1 Base de données (priorité 1)
| Fichier | Action | Dépend de |
|---|---|---|
| `supabase/migrations/20260101003300_agence_phase_flags.sql` | ✅ fait | — |
| `supabase/migrations/20260101003400_agence_phase1_schema.sql` | snippet/widget, chunks/embeddings, prospects, research, telegram links, usage, RLS, RPC vectoriel | migration 033 |
| `supabase/migrations/20260101003500_agence_payment.sql` | `agence_orders` / lien paiement → activation abonnement + `onboarding_status` | choix paiement |

### 4.2 Edge Functions (priorité 1–2)
| Fonction | Action |
|---|---|
| `agence-lead` | ✅ gating Phase 2 fait ; ajouter génération `snippet_key`, retour du snippet, statut onboarding, lien paiement ; ne créer que les agents actifs. |
| `agence-chat` | Ajouter **RAG vectoriel** (recherche `match_knowledge_chunks` sur `tenant_id` + agent), citation des sources, contrôle `is_active` et clé widget, rate-limit/quotas, `usage_logs` ; DeepSeek → Gemini. |
| `agence-widget` *(nouvelle)* | `GET /widget-config?key=...` : config publique minimale du tenant (branding, agent actif) ; sert le snippet `<script>` ; aucune donnée sensible. |
| `agence-knowledge` *(nouvelle)* | Upload texte/PDF/URL/Google Drive → extraction → chunks → embeddings Gemini 768 → `agence_knowledge_chunks` ; statut ; RLS ; limite taille. |
| `agence-telegram` *(nouvelle)* | Webhook Telegram (`/telegram/webhook`) : vérif secret, mapping `chat_id ↔ tenant`, appelle `agence-chat` (mode interne/RAG), réponse + logs ; commande `/start`, `/help`. |
| `agence-prospects` *(nouvelle)* | Recherche Google Places (Texte/Search Nearby) + Agent Reach (enrichissement web), déduplication, score, insertion `agence_prospects` ; utilisé par n8n. |
| `agence-google-oauth` *(nouvelle)* | `/google/oauth/start` + `/google/callback` : OAuth Gmail (`gmail.readonly` ou `gmail.modify` + `gmail.send`), Calendar, Sheets, Drive ; stockage tokens dans `agence_channels` (service/RLS) ; refresh token. |
| `agence-dashboard` *(nouvelle)* | Métriques/leads/conversations/usage/prospects pour le dashboard ; auth Supabase (RLS) ou clé de session ; ne jamais exposer les tokens. |

### 4.3 Relais Node (`/opt/e-booklive/relay/server.js` → `tools/deploy/relay-server.js`)
| Action | État |
|---|---|
| `POST /research` Agent Reach (clé, allowlist, execFile) | ✅ fait + testé |
| `POST /telegram/webhook` (secret Telegram) → `agence-telegram` ou traitement direct | à faire (dès token valide) |
| `GET /google/callback` → échange OAuth Google | à faire |
| `GET /widget.js` / snippet public → charge `agence-widget` | à faire |
| Rate-limit `/research` et journalisation | à faire |
| WhatsApp/Instagram webhooks existants | ✅ ne pas toucher (Phase 2) |

### 4.4 n8n (auto-hébergé, `/opt/n8n`)
| Workflow | État / action |
|---|---|
| `HpYtoPGDKM51fiie` — Agent IA multi-tenant (webhook `agence-chat`) | ✅ conservé ; brancher `agence-chat` RAG |
| `QIOWwkgwSpGJt0wY` — Agent Recherche (Agent Reach) | ✅ fait + testé (`/n8n/webhook/agence-recherche`) |
| `agence-prospection-b2b` *(nouveau)* | Déclencheur (webhook/cron) → `agence-prospects` (Places) + Agent Reach (enrichissement) → DeepSeek score/message → Resend/Gmail → Calendar/Sheets → `agence_prospects`/`agence_leads` ; opt-in/consentement. |
| `agence-knowledge-ingest` *(nouveau)* | Après upload : extraction (PDF/URL/Drive) → `agence-knowledge` ; statut ; notification. |
| `agence-telegram` *(nouveau)* | Webhook → `agence-telegram` ; ou traitement direct ; log. |
| `agence-notify` *(nouveau)* | Nouveau lead / erreur → WhatsApp admin + Resend. |
| `agence-dashboard-sync` *(nouveau)* | Agrégats quotidiens (optionnel). |

Chaque workflow reste **multi-tenant** : `tenant_slug`/`tenant_id` en entrée, clé de service, aucun secret dans les réponses.

### 4.5 Frontend client (`web/studio-agence/`)
| Fichier | Action |
|---|---|
| `index.html` + `app.js` | ✅ flags Phase 1/2 faits (3 cartes + 2 « Bientôt ») ; à ajouter : **générateur de snippet** après onboarding, lien dashboard, preuve d’essai, note paiement. |
| `styles.css` | ✅ styles phase ; à compléter dashboard. |
| `dashboard.html` + `dashboard.js` *(nouveaux)* | Connexion (Supabase Auth ou clé d’accès tenant), vue : agents actifs/soon, base de connaissances + upload, snippet copiable, conversations/leads, prospects/recherche, usage/quota, packs/paiement, réglages. |
| `meta.html` | ✅ interne ; garder les connexions Meta prêtes, badge « Phase 2 » ; ne pas exposer publiquement les boutons pendant la phase 2. |
| `widget.js` *(nouveau)* | Snippet public par tenant : bulle chat, appels `POST /functions/v1/agence-chat` avec `tenant_key`/`session_id`, streaming optionnel, i18n FR/AR/Darija, branding. |
| `lib/pages/*` (Flutter) | Aucune modif nécessaire pour Studio Agence (déjà lien vers le site) ; `legal_pages.dart` à jour ✅. |

### 4.6 Tests / QA
- `tools/qa/test_agence_phase1.cjs` : lead Phase 1 OK, Phase 2 refusée ; snippet généré ; chat widget avec RAG ; quota ; RLS inter-tenant (tenant A ne lit pas B).
- `tools/qa/test_telegram.cjs` : `getMe` + webhook + mapping tenant.
- `tools/qa/test_google_places.cjs` : Places OK, 0 résultat, quota.
- `tools/qa/test_prospection_e2e.cjs` : Places → Agent Reach → email (mode test Resend `delivered@resend.dev`) → Sheets/Calendar.
- `tools/qa/test_dashboard.cjs` : login, données tenant, pas de fuite de tokens.
- Non-régression : Boutique/CV, Meta/WhatsApp (actifs Phase 2), n8n chat + recherche, pages légales, App Review.
- Test réel : DM Instagram + WhatsApp (déjà câblés) ; capture screencast App Review.

---

## 5. Ordre d’exécution proposé

| Étape | Livrable | Durée estimée | Blocage |
|---|---|---|---|
| **J0 — fait** | Audit, Agent Reach + n8n, flags Phase 1/2, site + lead gating | ✅ | — |
| **J1** | Migration 034 + `agence-chat` RAG + `agence-widget` + snippet + dashboard v1 (connexion, snippet, agents) | 1 journée | — |
| **J2** | `agence-knowledge` + upload PDF/URL/Drive + embeddings + RAG effectif ; `agence-telegram` + mapping | 1 journée | **token Telegram valide** |
| **J3** | `agence-prospects` + Google Places + workflow n8n prospection + Agent Reach enrichissement + Resend/Gmail/Calendar/Sheets | 1 journée | **Places API activée** + OAuth Google |
| **J4** | Paiement/activation automatique (YouCan/SasPay) + webhook → abonnement/tenant ; dashboard paiement | 1 journée | **choix prestataire** |
| **J5** | Tests E2E, RLS, non-régression, documentation, mise à jour App Review kit | 0,5–1 journée | — |
| **Phase 2** | Réactiver `instagram_dm`/`whatsapp` (`is_active=true`) après validation Meta ; tests clients | à la validation | **Fatima’s Business + App Review** |

---

## 6. Blocages à lever par l’utilisatrice (dans l’ordre)

1. **Telegram** : remplacer `TOKEN_BOT_TELEGRAM` par le vrai token de @BotFather (format `123456789:AA...`). Le token actuel est le texte `the HTTP API:` → inutilisable.  
   → Puis `agent-reach`/bot Telegram peut être testé ; le workflow RAG Telegram sera branché.
2. **Google Places** : activer **Places API (New)** + facturation dans le projet Google, autoriser la clé `APIPLACE-GOOGLE_MAPS` (ou en créer une dédiée) ; testera `200` au lieu de `403 Permission denied`.
3. **Google OAuth** : confirmer le compte Google et les scopes voulus (Gmail lecture/envoi, Calendar, Sheets, Drive) ; ajouter le redirect URI `https://e-booklive.offboard-hub.com/google/callback` ; dire ce qu’est `JSON_GOOGLE` (service account ? chemin ?). Si tu veux seulement l’envoi d’e-mails, **Resend suffit** ; Gmail devient utile pour lire/répondre.
4. **Paiement packs** : choisir YouCan (déjà configuré) ou SasPay ; confirmer les prix 990/1 990/3 900 MAD et l’essai 7 jours.
5. **Meta** : attendre l’accès **Fatima’s Business** puis lancer vérification Business + App Review ; Phase 2 reste masquée en attendant. Le socle Instagram/WhatsApp reste opérationnel pour ton compte.
6. **Agent Reach** : les canaux par défaut (web, GitHub, YouTube, Bilibili, V2EX) sont prêts ; X/Reddit/LinkedIn/Instagram nécessitent une connexion navigateur (optionnel, plus tard). Les recherches sont **en lecture seule**.

---

## 7. Commandes de test Agent Reach (déjà opérationnelles)

```bash
# Relais (depuis le serveur) — clé dans /opt/e-booklive/.env (RESEARCH_API_KEY)
curl -s -X POST http://127.0.0.1:3001/research \
  -H 'Content-Type: application/json' -H "x-research-key: $RESEARCH_API_KEY" \
  -d '{"mode":"search","query":"agents IA PME Maroc","limit":5}'

# n8n (public, même résultat)
curl -s -X POST https://e-booklive.offboard-hub.com/n8n/webhook/agence-recherche \
  -H 'Content-Type: application/json' \
  -d '{"mode":"search","query":"agents IA PME Maroc","limit":5}'
```

Modes disponibles : `search` (web), `read` (`url`), `github` (`target`, `action: search|read`), `youtube`, `channels`. Exemple `read` : `{"mode":"read","url":"https://..."}`.

---

## 8. Notes OpenRouter (modèles économiques utilisés)
- `deepseek/deepseek-chat` et `openai/gpt-oss-20b` : plan exploitable, coût minimal.
- `google/gemini-3.5-flash` : réponse partielle ; `nvidia/nemotron-3.5-lightning:free` : vide ce jour.
- Aucun modèle premium (Claude/GPT-6/Gemini-4) utilisé pour ce plan.

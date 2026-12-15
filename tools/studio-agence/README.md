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

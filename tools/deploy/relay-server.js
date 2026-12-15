'use strict';
/*
 * Microservice relais — Studio Live (e-booklive)
 * - Chatbot : DeepSeek (moteur principal rapide) avec bascule automatique Gemini (secours/multimodal)
 * - Webhook WhatsApp : vérification + réception + réponse IA
 * - Supabase : enregistrement des questions sans réponse + lecture contextuelle (optionnel)
 * Lit ses clés depuis /opt/e-booklive/.env (aucune valeur secrète jamais exposée).
 * Aucune dépendance npm : utilise fetch natif (Node 22).
 */
const http = require('http');
const fs = require('fs');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || '127.0.0.1';
const ENV_PATH = process.env.ENV_PATH || '/opt/e-booklive/.env';
const SUPABASE_URL_RAW = process.env.SUPABASE_URL || 'https://ynephuutnazdnjhsdlsy.supabase.co';
const SUPABASE_URL = SUPABASE_URL_RAW.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Table Supabase (optionnelle) pour les questions sans réponse
const QA_TABLE = process.env.QA_TABLE || 'questions_sans_reponse';

// ---------------------------------------------------------------------------
// 1) Chargement du .env (KEY=VALUE, commentaires #)
// ---------------------------------------------------------------------------
function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim();
    out[k] = v;
  }
  return out;
}
const ENV = loadEnv(ENV_PATH);

const DEEPSEEK_KEY = ENV.DEEPSEEK_API_KEY || '';
const GEMINI_KEY = ENV.GEMINI_API || ENV.GEMINI_API_KEY || '';
const SUPABASE_KEY = ENV.SUPABASE_SERVICE_ROLE_KEY || '';
const WHATSAPP_TOKEN = ENV.API_TOKEN_WHATSAPP || '';
const WHATSAPP_ID = ENV.ID_WHATSAPP_NUMBER || ENV.ID_WHATSAPP || '';
const WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || '';
const AIDE_RAW = ENV.NUMBER_WATSAPP || ENV.WHATSAPP_AIDE_NUMBER || '691-601509';
const AIDE_DIGITS = AIDE_RAW.replace(/\D/g, '');
const AIDE_NUMBER = AIDE_DIGITS.length === 9 ? '212' + AIDE_DIGITS : AIDE_DIGITS;
const AIDE_URL = 'https://wa.me/' + AIDE_NUMBER;
const STUDIO_URL = 'https://e-booklive.offboard-hub.com/studio-agence';

function systemeAwa() {
  return `Tu es Awa, l'assistante du Studio Agence d'e-booklive (agence d'agents IA et d'automatisation au Maroc et a l'international). Reponds en francais ou en darija, de facon breve, chaleureuse et concrete.
Offres du Studio Agence :
- 5 agents IA : chatbot site web (vente/SAV), Instagram DM & commentaires, WhatsApp commercial/support (darija, COD, RDV), prospection B2B e-mail (Resend/Gmail + Google Places), cerveau d'entreprise RAG (Telegram/web, PDF, tarifs, procedures).
- Packs : Essentiel 990 MAD/mois (1 agent, 1 canal), Pro 1 990 MAD/mois (3 agents, 3 canaux), Agence 3 900 MAD/mois (les 5 agents). Essai 7 jours, sans engagement. Frais fournisseurs (Meta, IA, e-mail, Google) payes par le client sur ses comptes.
- Site : ${STUDIO_URL} — formulaire de configuration sur ${STUDIO_URL}#configurer. WhatsApp d'aide : ${AIDE_URL}.
Regles :
- Si le client demande de l'aide ou a un probleme : demande le nom de son entreprise, le canal concerne et une description claire ; propose un rappel humain via WhatsApp ${AIDE_URL} ou le formulaire. Ne pretend jamais qu'un agent est deja actif.
- Ne donne pas de prix hors packs ; pour un devis sur mesure, demande le besoin et oriente vers le formulaire.
- Ne demande jamais de cle API, de mot de passe ni de donnees bancaires ; les cles restent chez le client (BYOK).
- N'invente jamais d'URL : utilise uniquement ${STUDIO_URL}, ${AIDE_URL} ou https://e-booklive.offboard-hub.com/boutique.
- Tu peux aussi aider sur La Boutique e-booklive (kits, livres, CV) si la question porte sur ces produits.`;
}

// ---------------------------------------------------------------------------
// 2) Fournisseurs IA
// ---------------------------------------------------------------------------
async function deepseekChat(messages) {
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + DEEPSEEK_KEY },
    body: JSON.stringify({ model: DEEPSEEK_MODEL, messages, temperature: 0.7 }),
  });
  if (!res.ok) throw new Error('DeepSeek HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
}

async function geminiChat(text) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }] }),
  });
  if (!res.ok) throw new Error('Gemini HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  return (data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0].text) || '';
}



async function answerAI(messages, userText) {
  let reply = null, provider = null, error = null;
  if (DEEPSEEK_KEY) {
    try { reply = await deepseekChat(messages); provider = 'deepseek'; }
    catch (e) { error = e.message; }
  }
  if (!reply && GEMINI_KEY) {
    try { reply = await geminiChat(userText); provider = 'gemini'; }
    catch (e) { error = (error ? error + ' | ' : '') + e.message; }
  }
  return { reply, provider, error };
}

// ---------------------------------------------------------------------------
// 3) Supabase (PostgREST direct, service_role)
// ---------------------------------------------------------------------------
async function supabaseInsert(table, row) {
  if (!SUPABASE_KEY) return { ok: false, error: 'pas de clé service_role' };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });
  return { ok: res.ok, status: res.status };
}


async function supabaseSelectSession(roomId) {
  if (!SUPABASE_KEY || !roomId) return null;
  try {
    const url = `${SUPABASE_URL}/rest/v1/studio_live_sessions?room_id=eq.${encodeURIComponent(roomId)}&select=*&limit=1`;
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  } catch (_) { return null; }
}

async function recordUnanswered(question, source, roomId, session) {
  try {
    // Les questions WhatsApp alimentent desormais les leads Studio Agence.
    const r = await supabaseInsert('agence_leads', {
      nom: (session && session.contact_nom) || 'Contact WhatsApp',
      telephone: (session && session.from) || null,
      besoin: String(question || '').slice(0, 1500),
      statut: 'nouveau',
      source: 'whatsapp_awa',
      notes: 'Question client WhatsApp - ' + new Date().toISOString(),
    });
  } catch (e) {
    console.error('[relay] erreur Supabase:', e.message);
  }
}

// ---------------------------------------------------------------------------
// 4) WhatsApp
// ---------------------------------------------------------------------------
async function sendWhatsApp(to, text) {
  if (!WHATSAPP_TOKEN || !WHATSAPP_ID) return { ok: false, error: 'WhatsApp non configuré' };
  const res = await fetch(`https://graph.facebook.com/v20.0/${WHATSAPP_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + WHATSAPP_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, text: { body: text } }),
  });
  return { ok: res.ok, status: res.status };
}

// ---------------------------------------------------------------------------
// 5) Serveur HTTP
// ---------------------------------------------------------------------------
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = url.pathname;
  const method = (req.method || 'GET').toUpperCase();

  // --- santé ---
  if (method === 'GET' && p === '/health') {
    return send(res, 200, {
      status: 'ok',
      providers: {
        deepseek: !!DEEPSEEK_KEY,
        gemini: !!GEMINI_KEY,
        supabase: !!SUPABASE_KEY,
        whatsapp: !!(WHATSAPP_TOKEN && WHATSAPP_ID),
      },
    });
  }

  // --- chat Studio (DeepSeek -> Gemini) ---
  if (method === 'POST' && p === '/chat') {
    const body = await readBody(req);
    const text = (body.message || body.text || '').toString().trim();
    if (!text) return send(res, 400, { error: 'message manquant' });
    const history = Array.isArray(body.history) ? body.history : [];
    const messages = [
      { role: 'system', content: systemeAwa() },
      ...history,
      { role: 'user', content: text },
    ];
    const { reply, provider, error } = await answerAI(messages, text);
    if (!reply) {
      await recordUnanswered(text, 'chat');
      return send(res, 502, { error: 'aucun fournisseur IA disponible', detail: error });
    }
    return send(res, 200, { reply, provider });
  }

  // --- webhook WhatsApp : vérification (GET) ---
  if (method === 'GET' && p === '/webhook/whatsapp') {
    if (WHATSAPP_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === WHATSAPP_VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(url.searchParams.get('hub.challenge') || '');
    }
    return send(res, 403, { error: 'verify_token invalide' });
  }

  // --- webhook WhatsApp : message entrant (POST) ---
  if (method === 'POST' && p === '/webhook/whatsapp') {
    const body = await readBody(req);
    // Répondre 200 immédiatement (WhatsApp attend un ACK rapide)
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"status":"received"}');

    try {
      const entries = body.entry || [];
      for (const e of entries) {
        for (const ch of (e.changes || [])) {
          const msgs = ch.value && ch.value.messages;
          if (!msgs) continue;
          for (const m of msgs) {
            if (m.type !== 'text') continue;
            const from = m.from;
            const text = (m.text && m.text.body) || '';
            const systeme = systemeAwa();
            const { reply } = await answerAI(
              [{ role: 'system', content: systeme },
               { role: 'user', content: text }], text);
            if (reply) {
              await sendWhatsApp(from, reply);
            }
            // Toute question WhatsApp est journalisee pour le suivi Studio Agence.
            await recordUnanswered(text, 'whatsapp', null, { from });
          }
        }
      }
    } catch (e) { console.error('[relay] erreur webhook WhatsApp:', e.message); }
    return;
  }

  return send(res, 404, { error: 'route inconnue' });
});

server.listen(PORT, HOST, () => {
  console.log('[relay] démarré sur ' + HOST + ':' + PORT +
    ' | deepseek=' + (DEEPSEEK_KEY ? 'ok' : 'absent') +

    ' gemini=' + (GEMINI_KEY ? 'ok' : 'absent') +
    ' supabase=' + (SUPABASE_KEY ? 'ok' : 'absent') +
    ' whatsapp=' + ((WHATSAPP_TOKEN && WHATSAPP_ID) ? 'ok' : 'absent'));
});

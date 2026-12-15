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
const OPENROUTER_KEY = ENV.OPENROUTER_API_KEY || '';
const OPENROUTER_BASE = (ENV.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const OPENROUTER_MODEL = ENV.OPENROUTER_MODEL || 'deepseek/deepseek-chat';
const WHATSAPP_TOKEN = ENV.API_TOKEN_WHATSAPP || '';
const WHATSAPP_ID = ENV.ID_WHATSAPP || '';
const WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || '';
const AIDE_NUMBER = ENV.WHATSAPP_AIDE_NUMBER || '212621242761';
const AIDE_URL = 'https://wa.me/' + AIDE_NUMBER;
const STUDIO_URL = 'https://e-booklive.offboard-hub.com/studio-live';

function systemeAwa() {
  return `Tu es Awa, l'assistante e-booklive (La Boutique + Studio Live). Reponds en francais, de facon concise et utile.
Regles :- Ne pretend jamais fournir un compte WhatsApp Business ou un "WhatsApp pro" : le Pack Complet contient des scripts WhatsApp, pas un compte ni un numero.
- Si on demande comment garder ses clients ou avoir un WhatsApp professionnel : explique que le Pack contient des scripts prets a copier, propose le Studio Live (${STUDIO_URL}) et le lien d'aide WhatsApp (${AIDE_URL}).
- Si on demande un lien : donne uniquement ${STUDIO_URL}, ${AIDE_URL} ou le lien de la boutique https://e-booklive.offboard-hub.com/boutique. N'invente jamais d'URL.
- Ne demande jamais de donnees bancaires ni de mot de passe.`;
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


async function openrouterChat(messages) {
  const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + OPENROUTER_KEY,
      'HTTP-Referer': 'https://e-booklive.offboard-hub.com',
      'X-Title': 'e-booklive',
    },
    body: JSON.stringify({ model: OPENROUTER_MODEL, messages, temperature: 0.7, max_tokens: 400 }),
  });
  if (!res.ok) throw new Error('OpenRouter HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
}

async function answerAI(messages, userText) {
  let reply = null, provider = null, error = null;
  if (OPENROUTER_KEY) {
    try { reply = await openrouterChat(messages); provider = 'openrouter'; }
    catch (e) { error = e.message; }
  }
  if (!reply && DEEPSEEK_KEY) {
    try { reply = await deepseekChat(messages); provider = 'deepseek'; }
    catch (e) { error = (error ? error + ' | ' : '') + e.message; }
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
    const r = await supabaseInsert(QA_TABLE, {
      question, source,
      room_id: roomId || null,
      user_id: session && session.user_id ? session.user_id : null,
      subscription_id: session && session.subscription_id ? session.subscription_id : null,
      session_id: session && session.id ? session.id : null,
      created_at: new Date().toISOString(),
    });
    if (!r.ok) console.error('[relay] enregistrement question impossible (HTTP ' + r.status + ')');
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
        openrouter: !!OPENROUTER_KEY,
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
            const roomMatch = text.match(/\[room:([A-Za-z0-9_-]{6,80})\]/);
            const roomId = roomMatch ? roomMatch[1] : null;
            const session = roomId ? await supabaseSelectSession(roomId) : null;
            let systeme = systemeAwa();
            if (session) {
              const fiche = session.fiche_produit ? JSON.stringify(session.fiche_produit).slice(0, 1200) : '{}';
              const vitrine = Array.isArray(session.vitrine) ? JSON.stringify(session.vitrine).slice(0, 1200) : '[]';
              systeme += `\nTu réponds pour le vendeur du Studio Live "${session.titre || 'e-booklive'}". ` +
                `Fiche produit : ${fiche}. Vitrine Miroir : ${vitrine}. ` +
                `Si on demande un lien, un prix ou une disponibilité, utilise EXACTEMENT ces informations et ces liens. ` +
                `N'invente jamais de prix ni d'URL. Si l'information manque, invite à écrire au vendeur.`;
            }
            const { reply } = await answerAI(
              [{ role: 'system', content: systeme },
               { role: 'user', content: text }], text);
            if (reply) await sendWhatsApp(from, reply);
            else await recordUnanswered(text, 'whatsapp', roomId, session);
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
    ' openrouter=' + (OPENROUTER_KEY ? 'ok' : 'absent') +
    ' gemini=' + (GEMINI_KEY ? 'ok' : 'absent') +
    ' supabase=' + (SUPABASE_KEY ? 'ok' : 'absent') +
    ' whatsapp=' + ((WHATSAPP_TOKEN && WHATSAPP_ID) ? 'ok' : 'absent'));
});

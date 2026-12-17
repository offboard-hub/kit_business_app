'use strict';
/*
 * Microservice relais — Studio Live (e-booklive)
 * - IA : OpenRouter (moteur principal, modèle par fonctionnalité) -> DeepSeek direct -> Gemini
 * - Webhook WhatsApp : vérification + réception + réponse IA
 * - Supabase : enregistrement des questions sans réponse + lecture contextuelle (optionnel)
 * Lit ses clés depuis /opt/e-booklive/.env (aucune valeur secrète jamais exposée).
 * Aucune dépendance npm : utilise fetch natif (Node 22).
 */
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || '127.0.0.1';
const ENV_PATH = process.env.ENV_PATH || '/opt/e-booklive/.env';
const SUPABASE_URL_RAW = process.env.SUPABASE_URL || 'https://ynephuutnazdnjhsdlsy.supabase.co';
const SUPABASE_URL = SUPABASE_URL_RAW.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Phase 4 — OpenRouter principal, DeepSeek secours, modèle par fonctionnalité.
const MODELES_OPENROUTER = {
  default: 'openai/gpt-oss-20b',
  chat: 'openai/gpt-oss-20b',
  awa: 'openai/gpt-oss-20b',
  telegram: 'openai/gpt-oss-20b',
  cerveau: 'openai/gpt-oss-20b',
  whatsapp: 'openai/gpt-oss-20b',
  instagram: 'openai/gpt-oss-20b',
  prospection: 'openai/gpt-oss-20b',
  video: 'openai/gpt-oss-20b',
};
function modeleOpenRouter(tache) {
  const t = String(tache || 'default').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return ENV['OPENROUTER_MODEL_' + t] || process.env['OPENROUTER_MODEL_' + t] || ENV.OPENROUTER_MODEL || process.env.OPENROUTER_MODEL || MODELES_OPENROUTER[tache] || MODELES_OPENROUTER.default;
}
function modeleDeepSeek(tache) {
  const t = String(tache || 'default').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return ENV['DEEPSEEK_MODEL_' + t] || process.env['DEEPSEEK_MODEL_' + t] || DEEPSEEK_MODEL;
}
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
const OPENROUTER_KEY = ENV.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || '';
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
const META_APP_ID = ENV.META_APP_ID || process.env.META_APP_ID || '';
const META_APP_SECRET = ENV.META_APP_SECRET || process.env.META_APP_SECRET || '';
const META_VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN || ENV.WHATSAPP_VERIFY_TOKEN || '';
const META_REDIRECT_URI = process.env.META_REDIRECT_URI || ENV.META_REDIRECT_URI || (STUDIO_URL.replace('/studio-agence', '') + '/meta/callback');
const META_SCOPES = process.env.META_SCOPES || ENV.META_SCOPES || 'instagram_basic,instagram_manage_messages,instagram_manage_comments,pages_show_list,pages_read_engagement';
const META_IG_APP_ID = ENV.META_INSTAGRAM_APP_ID || process.env.META_INSTAGRAM_APP_ID || '';
const META_IG_APP_SECRET = ENV.META_INSTAGRAM_APP_SECRET || process.env.META_INSTAGRAM_APP_SECRET || '';
const META_IG_SCOPES = process.env.META_IG_SCOPES || ENV.META_IG_SCOPES || 'instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_manage_insights';
const META_CONFIG_ID = ENV.META_CONFIG_ID || process.env.META_CONFIG_ID || '';
const UNIFIED_SCOPES = 'instagram_basic,instagram_manage_messages,instagram_manage_comments';
const META_SECRET = META_APP_SECRET || META_IG_APP_SECRET || '';
const IG_GRAPH = 'https://graph.instagram.com/v21.0';
const META_GRAPH = 'https://graph.facebook.com/v20.0';
const AGENCE_SLUG = 'studio-agence';
const META_BASE = STUDIO_URL.replace('/studio-agence', '');
const RESEARCH_KEY = ENV.RESEARCH_API_KEY || process.env.RESEARCH_API_KEY || '';
const TELEGRAM_TOKEN = ENV.TELEGRAM_BOT_TOKEN || ENV.TOKEN_BOT_TELEGRAM || process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_SECRET = ENV.TELEGRAM_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || '';
const BYOK_KEY = ENV.BYOK_ENC_KEY || process.env.BYOK_ENC_KEY || '';

// Google OAuth (Gmail / Calendar / Sheets / Drive / Search Console)
const GOOGLE_CLIENT_ID = ENV.GOOGLE_OAUTH_CLIENT_ID || ENV.ID_CLIENT_GOOGLE || '';
const GOOGLE_CLIENT_SECRET = ENV.GOOGLE_OAUTH_CLIENT_SECRET || ENV.ID_SECRET_CLIENT_GOOGLE || '';
const GOOGLE_REDIRECT_HOME = 'https://e-booklive.offboard-hub.com';
const GOOGLE_REDIRECT_CALLBACK = ENV.GOOGLE_OAUTH_REDIRECT_URI || 'https://e-booklive.offboard-hub.com/google/callback';
const GOOGLE_STATE_SECRET = ENV.META_APP_SECRET || GOOGLE_CLIENT_SECRET || 'studio-agence';
const GOOGLE_SCOPES = [
  'openid', 'email', 'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/webmasters',
].join(' ');

function escapeHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function googleSend(res, code, html) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

const GOOGLE_SITE = 'https://e-booklive.offboard-hub.com/';
const GOOGLE_SITEMAP = 'https://e-booklive.offboard-hub.com/sitemap.xml';

const TELEGRAM_API = 'https://api.telegram.org/bot' + TELEGRAM_TOKEN;
const AGENT_REACH_BIN = process.env.AGENT_REACH_BIN || '/opt/agent-reach/.local/bin/agent-reach';
const AGENT_REACH_HOME = process.env.AGENT_REACH_HOME || '/opt/agent-reach';


function systemeAwa() {
  return `Tu es Awa, l'assistante du Studio Agence d'e-booklive (agence d'agents IA et d'automatisation au Maroc et a l'international). Reponds en francais ou en darija, de facon breve, chaleureuse et concrete.
Offres du Studio Agence :
- 3 agents OUVERTS : chatbot site web (vente/SAV 24h/24), prospection B2B (e-mail, Google Places), cerveau d'entreprise RAG (Telegram/web, documents, tarifs, procedures). Instagram et WhatsApp : liste d'attente VIP, validation Meta en cours, AUCUNE date promise.
- Forfaits : Starter 390 MAD/mois (1 agent), Business 890 MAD/mois (3 agents), Scale 1 790 MAD/mois (multi-sites/equipes) ; annuel -20 %. Essai 7 jours, sans engagement. Frais fournisseurs (IA, e-mail, Google) payes par le client sur ses comptes ; BYOK possible dans /app.
- Catalogue par agent : socle Essentiel, options Connecte, Sur mesure en liste d'attente / sur devis, sans date promise. Site : ${STUDIO_URL} ; espace client : https://e-booklive.offboard-hub.com/app ; WhatsApp d'aide : ${AIDE_URL}.
Regles :
- Si le client demande de l'aide ou a un probleme : demande le nom de son entreprise, le canal concerne et une description claire ; propose un rappel humain via WhatsApp ${AIDE_URL} ou le formulaire. Ne pretend jamais qu'un agent est deja actif.
- Donne uniquement les forfaits Starter 390 / Business 890 / Scale 1 790 MAD/mois (annuel -20 %) ou le catalogue par agent (Essentiel/Connecte/Sur mesure) ; ne cite jamais 990/1 990/3 900 ni "5 agents". Pour un devis sur mesure, demande le besoin et oriente vers le formulaire ou /studio-agence/rendez-vous.
- Ne demande jamais de cle API, de mot de passe ni de donnees bancaires ; les cles restent chez le client (BYOK).
- N'invente jamais d'URL : utilise uniquement ${STUDIO_URL}, ${AIDE_URL} ou https://e-booklive.offboard-hub.com/boutique.
- Tu peux aussi aider sur La Boutique e-booklive (kits, livres, CV) si la question porte sur ces produits.
- Tu reponds uniquement aux messages entrants : tu n'envoies jamais de message non sollicite, de publicite ou de relance automatique.
- Si le client demande a ne plus etre contacte (STOP, arreter, ne plus m'ecrire), confirme-le et ne relance pas.
- Pour toute demande sensible (remboursement, reclamation, donnees personnelles), propose un rappel humain via ${AIDE_URL} ou ${STUDIO_URL}.`;
}

// ---------------------------------------------------------------------------
// 2) Fournisseurs IA
// ---------------------------------------------------------------------------
async function deepseekChat(messages, keyOverride, tache) {
  const k = keyOverride || DEEPSEEK_KEY;
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k },
    body: JSON.stringify({ model: modeleDeepSeek(tache), messages, temperature: 0.7 }),
  });
  if (!res.ok) throw new Error('DeepSeek HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
}

async function openrouterChat(messages, keyOverride, tache) {
  const k = keyOverride || OPENROUTER_KEY;
  if (!k) throw new Error('OpenRouter: clé absente');
  const model = modeleOpenRouter(tache);
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + k,
      'HTTP-Referer': 'https://e-booklive.offboard-hub.com',
      'X-Title': 'e-booklive',
    },
    body: JSON.stringify({ model, messages, temperature: 0.7 }),
  });
  if (!res.ok) throw new Error('OpenRouter HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  return data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
}

async function geminiChat(text, keyOverride) {
  const k = keyOverride || GEMINI_KEY;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(k)}`;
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



async function answerAI(messages, userText, keys, endpoints, tache) {
  let reply = null, provider = null, error = null;
  const kOR = (keys && keys.openrouter) || OPENROUTER_KEY;
  const kDeep = (keys && keys.deepseek) || DEEPSEEK_KEY;
  const kGem = (keys && keys.gemini) || GEMINI_KEY;
  if (endpoints && endpoints.length) {
    const ep = endpoints[0];
    const sys = (messages.find((m) => m.role === 'system') || {}).content || '';
    try { reply = await customChat(ep, sys, userText); provider = 'custom:' + ep.nom; }
    catch (e) { error = e.message; }
  }
  // OpenRouter principal (modèle de la fonctionnalité), DeepSeek direct en secours.
  if (!reply && kOR) {
    try { reply = await openrouterChat(messages, kOR, tache); provider = (keys && keys.openrouter) ? 'openrouter-byok' : 'openrouter'; }
    catch (e) { error = e.message; }
  }
  if (!reply && kDeep) {
    try { reply = await deepseekChat(messages, kDeep, tache); provider = (keys && keys.deepseek) ? 'deepseek-byok' : 'deepseek'; }
    catch (e) { error = (error ? error + ' | ' : '') + e.message; }
  }
  if (!reply && kGem) {
    try { reply = await geminiChat(userText, kGem); provider = (keys && keys.gemini) ? 'gemini-byok' : 'gemini'; }
    catch (e) { error = (error ? error + ' | ' : '') + e.message; }
  }
  return { reply, provider, error };
}

function dechiffrerByok(valeur) {
  try {
    const [v, ivB64, ctB64] = String(valeur || '').split('.');
    if (v !== 'v1' || !BYOK_KEY || !ivB64 || !ctB64) return '';
    const key = Buffer.from(BYOK_KEY, 'base64');
    const iv = Buffer.from(ivB64, 'base64');
    const data = Buffer.from(ctB64, 'base64');
    if (key.length !== 32 || data.length < 17) return '';
    const tag = data.subarray(data.length - 16);
    const enc = data.subarray(0, data.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}

async function clesByokTelegram(tenantId) {
  const out = {};
  try {
    const rows = await sbGetMeta('client_api_keys', `client_id=eq.${tenantId}&statut=eq.valide&select=provider,encrypted_key`);
    for (const row of (rows || [])) {
      const clair = dechiffrerByok(row.encrypted_key);
      if (clair) out[row.provider] = clair;
    }
  } catch (e) { console.error('[byok] telegram :', e.message); }
  return out;
}

async function configAgentTelegram(tenantId, agentKey) {
  try {
    const rows = await sbGetMeta('agent_configs', `client_id=eq.${tenantId}&agent=eq.${agentKey}&select=config`);
    const c = rows && rows[0] && rows[0].config ? rows[0].config : {};
    return [c.objectif ? 'Objectif : ' + c.objectif : '', c.ton ? 'Ton : ' + c.ton : '', c.instructions ? 'Instructions : ' + c.instructions : ''].filter(Boolean).join(' | ');
  } catch (e) { return ''; }
}

async function endpointsByokTelegram(tenantId) {
  const out = [];
  try {
    const rows = await sbGetMeta('client_ai_endpoints', `client_id=eq.${tenantId}&statut=eq.valide&select=nom,format,base_url,modele,cle_chiffree,est_defaut&order=est_defaut.desc,created_at.asc`);
    for (const row of (rows || [])) {
      const cle = dechiffrerByok(row.cle_chiffree);
      if (cle) out.push({ nom: row.nom, format: row.format, base_url: row.base_url, modele: row.modele, cle });
    }
  } catch (e) { console.error('[byok] telegram endpoints :', e.message); }
  return out;
}

async function customChat(ep, systeme, texte) {
  let base = String(ep.base_url || '').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  let url, body;
  if (ep.format === 'anthropic') {
    url = /\/messages$/.test(base) ? base : (/\/v1$/.test(base) ? base + '/messages' : base + '/v1/messages');
    headers['x-api-key'] = ep.cle; headers['anthropic-version'] = '2023-06-01';
    body = { model: ep.modele, max_tokens: 700, system: systeme, messages: [{ role: 'user', content: texte }] };
  } else {
    url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    headers['Authorization'] = 'Bearer ' + ep.cle;
    body = { model: ep.modele, temperature: 0.6, max_tokens: 700, messages: [{ role: 'system', content: systeme }, { role: 'user', content: texte }] };
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const txt = await res.text();
  if (!res.ok) throw new Error('custom IA HTTP ' + res.status + ' ' + txt.slice(0, 160));
  let data = {}; try { data = JSON.parse(txt); } catch (_) {}
  const out = ep.format === 'anthropic'
    ? ((data.content || []).map((x) => x.text || '').join(''))
    : String((data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '');
  if (!out.trim()) throw new Error('custom IA réponse vide');
  return out.trim();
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


// ---------------------------------------------------------------------------
// 6) META / INSTAGRAM — OAuth, token, webhooks, suppression de données
// ---------------------------------------------------------------------------
function metaB64(s) { return Buffer.from(s, 'utf8').toString('base64url'); }
function metaUnb64(s) { return Buffer.from(s, 'base64url').toString('utf8'); }

function signMetaState(obj) {
  const payload = metaB64(JSON.stringify(obj));
  const sig = crypto.createHmac('sha256', META_SECRET || 'studio-agence').update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyMetaState(state) {
  try {
    const [payload, sig] = String(state || '').split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', META_SECRET || 'studio-agence').update(payload).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const obj = JSON.parse(metaUnb64(payload));
    if (!obj.ts || Date.now() - obj.ts > 30 * 60 * 1000) return null;
    return obj;
  } catch (_) { return null; }
}
function parseSignedRequest(sr) {
  try {
    const [sig, payload] = String(sr || '').split('.');
    if (!sig || !payload || !META_SECRET) return null;
    const expected = crypto.createHmac('sha256', META_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch (_) { return null; }
}
function metaHtml(title, body) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:Arial,sans-serif;background:#fbf8f0;color:#142033;margin:0;padding:40px 18px}main{max-width:760px;margin:0 auto;background:#fff;border:1px solid #e8dfcc;border-radius:18px;padding:28px}h1{font-family:Georgia,serif;font-size:28px;margin:0 0 12px;color:#0f5c44}p,li{font-size:14px;line-height:1.65;color:#435062}code{background:#f5efe1;border-radius:6px;padding:2px 6px;font-size:12px;word-break:break-all}pre{background:#f5efe1;border-radius:10px;padding:12px;overflow:auto;font-size:12px}a.btn{display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;font-weight:800;padding:12px 18px;border-radius:10px;margin:8px 8px 8px 0}.warn{background:#fff6e5;border:1px solid #e6c98b;border-radius:10px;padding:12px;font-size:13px}.ok{background:#e8f3ee;border:1px solid #b9dccd;border-radius:10px;padding:12px;font-size:13px}</style></head><body><main>${body}</main></body></html>`;
}
function metaSendHtml(res, code, html) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}
function readRawBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 2e6) req.destroy(); });
    req.on('end', () => resolve(d));
  });
}
async function metaGraph(path, token, opts) {
  const method = (opts && opts.method) || 'GET';
  let url = META_GRAPH + path;
  const init = { method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  if (method === 'GET') {
    url += (url.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
  } else {
    const body = new URLSearchParams(Object.assign({ access_token: token }, (opts && opts.body) || {}));
    init.body = body.toString();
  }
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Meta API ' + r.status + ' : ' + ((j.error && j.error.message) || JSON.stringify(j).slice(0, 200)));
  return j;
}
async function igApi(path, token, opts) {
  const method = (opts && opts.method) || 'GET';
  let url = IG_GRAPH + path;
  const init = { method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  if (method === 'GET') {
    url += (url.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
  } else {
    init.body = new URLSearchParams(Object.assign({ access_token: token }, (opts && opts.body) || {})).toString();
  }
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Instagram API ' + r.status + ' : ' + ((j.error && j.error.message) || JSON.stringify(j).slice(0, 200)));
  return j;
}
async function sbGetMeta(table, query) {
  if (!SUPABASE_KEY) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}
async function sbWriteMeta(table, method, body, query, prefer) {
  if (!SUPABASE_KEY) return { ok: false };
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query ? '?' + query : ''}`, {
      method,
      headers: {
        apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json', Prefer: prefer || 'return=representation',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const txt = await r.text();
    let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
    return { ok: r.ok, status: r.status, data, text: txt.slice(0, 300) };
  } catch (e) { return { ok: false, error: e.message }; }
}
async function ensureAgenceAgent(slug, agentKey, agentNom) {
  const tenants = await sbGetMeta('agence_tenants', `slug=eq.${encodeURIComponent(slug)}&select=id,nom_entreprise&limit=1`);
  if (!tenants || !tenants.length) throw new Error('Espace Studio Agence introuvable.');
  const tenant = tenants[0];
  let agents = await sbGetMeta('agence_agents', `tenant_id=eq.${tenant.id}&agent_key=eq.${encodeURIComponent(agentKey)}&select=id,agent_key&limit=1`);
  let agent = agents && agents[0];
  if (!agent) {
    const c = await sbWriteMeta('agence_agents', 'POST', { tenant_id: tenant.id, agent_key: agentKey, nom: agentNom, statut: 'actif' }, 'on_conflict=tenant_id,agent_key', 'resolution=merge-duplicates,return=representation');
    agent = Array.isArray(c.data) ? c.data[0] : c.data;
  }
  if (!agent || !agent.id) throw new Error('Impossible de préparer l’agent ' + agentKey);
  return { tenant, agent };
}
async function revokeMetaUser(userId) {
  if (!userId) return { removed: 0 };
  // supprime les canaux/tokens liés à cet utilisateur Meta
  const rows = await sbGetMeta('agence_channels', `canal=eq.instagram&select=id,config`);
  const ids = (rows || []).filter((r) => r.config && String(r.config.meta_user_id || '') === String(userId)).map((r) => r.id);
  for (const id of ids) await sbWriteMeta('agence_channels', 'DELETE', null, 'id=eq.' + id, 'return=minimal');
  return { removed: ids.length };
}
async function metaConversation(tenantId, agentId, externalId, contactNom, text, role) {
  let rows = await sbGetMeta('agence_conversations', `tenant_id=eq.${tenantId}&canal=eq.instagram&external_id=eq.${encodeURIComponent(externalId)}&select=id&limit=1`);
  let conv = rows && rows[0];
  if (!conv) {
    const c = await sbWriteMeta('agence_conversations', 'POST', { tenant_id: tenantId, agent_id: agentId, canal: 'instagram', external_id: externalId, contact_nom: contactNom || 'Contact Instagram', statut: 'ouverte' }, null, 'return=representation');
    conv = Array.isArray(c.data) ? c.data[0] : c.data;
  }
  if (!conv || !conv.id) return null;
  await sbWriteMeta('agence_messages', 'POST', { conversation_id: conv.id, tenant_id: tenantId, role, contenu: String(text || '').slice(0, 4000) }, null, 'return=minimal');
  await sbWriteMeta('agence_conversations', 'PATCH', { last_message_at: new Date().toISOString() }, 'id=eq.' + conv.id, 'return=minimal');
  return conv.id;
}
async function traiterMetaWebhook(body) {
  const entries = Array.isArray(body.entry) ? body.entry : [];
  const channels = await sbGetMeta('agence_channels', 'canal=eq.instagram&select=*&limit=20');
  for (const entry of entries) {
    const igId = String(entry.id || '');
    const ch = (channels || []).find((c) => c.config && (String(c.config.ig_user_id) === igId || String(c.config.page_id) === igId));
    if (!ch || !ch.config) continue;
    const cfg = ch.config;
    const token = cfg.page_access_token || cfg.access_token;
    if (!token) continue;
    const pageId = cfg.page_id;
    const tenantName = (await sbGetMeta('agence_tenants', `id=eq.${ch.tenant_id}&select=nom_entreprise&limit=1`))?.[0]?.nom_entreprise || 'votre entreprise';
    // Messages privés Instagram
    for (const ev of (entry.messaging || [])) {
      try {
        if (ev.message && ev.message.is_echo) continue;
        const text = (ev.message && ev.message.text || '').trim();
        if (!text || !ev.sender || !ev.sender.id) continue;
        const sender = String(ev.sender.id);
        await metaConversation(ch.tenant_id, ch.agent_id, sender, 'Contact Instagram', text, 'user');
        const systeme = systemeAwa() + `\nTu réponds pour le compte Instagram de ${tenantName}. Sois bref (2-4 phrases), chaleureux, et propose un humain si besoin.`;
        const { reply } = await answerAI([{ role: 'system', content: systeme }, { role: 'user', content: text }], text, undefined, undefined, 'instagram');
        if (reply) {
          const isIg = cfg.provider === 'instagram_login';
          const isUnified = cfg.provider === 'unified_login';
          const opt = { method: 'POST', body: { recipient: JSON.stringify({ id: sender }), message: JSON.stringify({ text: reply }), messaging_type: 'RESPONSE' } };
          if (isIg) await igApi(`/${cfg.ig_user_id}/messages`, token, opt);
          else if (isUnified) await metaGraph(`/${cfg.ig_user_id}/messages`, token, opt);
          else await metaGraph(`/${pageId}/messages`, token, opt);
          await metaConversation(ch.tenant_id, ch.agent_id, sender, 'Contact Instagram', reply, 'assistant');
        }
      } catch (e) { console.error('[meta] DM Instagram :', e.message); }
    }
    // Commentaires Instagram
    for (const change of (entry.changes || [])) {
      if (change.field !== 'comments') continue;
      try {
        const v = change.value || {};
        if (!v.id || !v.text || (v.from && String(v.from.id) === String(cfg.ig_user_id))) continue;
        const sender = String((v.from && v.from.id) || 'comment');
        const nom = (v.from && v.from.username) || 'Commentaire Instagram';
        await metaConversation(ch.tenant_id, ch.agent_id, sender, nom, v.text, 'user');
        const systeme = systemeAwa() + `\nTu réponds à un commentaire Instagram public de ${tenantName}. Réponse courte (1-2 phrases), utile, sans données personnelles ; invite à passer en DM pour les détails.`;
        const { reply } = await answerAI([{ role: 'system', content: systeme }, { role: 'user', content: v.text }], v.text, undefined, undefined, 'instagram');
        if (reply) {
          const isIg = cfg.provider === 'instagram_login';
          if (isIg) await igApi(`/${v.id}/replies`, token, { method: 'POST', body: { message: reply } });
          else await metaGraph(`/${v.id}/replies`, token, { method: 'POST', body: { message: reply } });
          await metaConversation(ch.tenant_id, ch.agent_id, sender, nom, reply, 'assistant');
        }
      } catch (e) { console.error('[meta] commentaire Instagram :', e.message); }
    }
  }
}


// ---------------------------------------------------------------------------
// 7) AGENT REACH — recherche web / GitHub / YouTube pour les agents
// ---------------------------------------------------------------------------
async function telegramSend(chatId, text) {
  if (!TELEGRAM_TOKEN) return { ok: false, error: 'token Telegram absent' };
  try {
    const r = await fetch(TELEGRAM_API + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text || '').slice(0, 3900), disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && j.ok !== false, status: r.status, error: j.description };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function handleTelegramUpdate(update) {
  try {
    const msg = update && (update.message || update.edited_message);
    if (!msg || !msg.chat || !msg.text) return;
    const chatId = String(msg.chat.id);
    const text = String(msg.text).trim().slice(0, 1500);
    const nom = [msg.from && msg.from.first_name, msg.from && msg.from.last_name].filter(Boolean).join(' ') || (msg.from && msg.from.username) || 'Contact Telegram';
    if (!text) return;

    // ---- Liaison d'un client Studio Agence : /start CODE ----
    const startMatch = text.match(/^\/start(?:\s+([A-Za-z0-9_-]{4,16}))?/i);
    if (startMatch) {
      const code = (startMatch[1] || '').toUpperCase();
      if (code) {
        const tenants = await sbGetMeta('agence_tenants', `telegram_link_code=eq.${encodeURIComponent(code)}&select=id,nom_entreprise,email&limit=1`);
        if (tenants && tenants[0]) {
          const tenant = tenants[0];
          const existing = await sbGetMeta('agence_channels', `canal=eq.telegram&external_id=eq.${encodeURIComponent(chatId)}&select=id&limit=1`);
          const cfg = { provider: 'telegram', tenant_id: tenant.id, chat_id: chatId, nom, username: (msg.from && msg.from.username) || '', linked_at: new Date().toISOString() };
          if (existing && existing[0]) {
            await sbWriteMeta('agence_channels', 'PATCH', { config: cfg, statut: 'actif', updated_at: new Date().toISOString() }, 'id=eq.' + existing[0].id, 'return=minimal');
          } else {
            await sbWriteMeta('agence_channels', 'POST', { tenant_id: tenant.id, canal: 'telegram', external_id: chatId, config: cfg, statut: 'actif' }, '', 'return=representation');
          }
          await sbWriteMeta('agence_tenants', 'PATCH', { telegram_chat_id: chatId, updated_at: new Date().toISOString() }, 'id=eq.' + tenant.id, 'return=minimal');
          await telegramSend(msg.chat.id, `✅ Telegram connecté à l'espace « ${tenant.nom_entreprise} ».\n\nPosez vos questions : je réponds à partir de vos informations, tarifs, FAQ et documents. Pour ajouter des connaissances : https://e-booklive.offboard-hub.com/app`);
          return;
        }
        await telegramSend(msg.chat.id, "Code de connexion introuvable ou expiré. Vérifiez le code dans votre e-mail de bienvenue / votre espace client, ou écrivez-nous : https://wa.me/212691601509");
        return;
      }
      await telegramSend(msg.chat.id, "Bonjour 👋 Je suis Awa, l'assistante du Studio Agence (e-booklive).\n\n• Client Studio Agence : envoyez /start VOTRE_CODE (code dans votre e-mail de bienvenue) pour connecter votre espace et poser vos questions sur vos documents.\n• Vous découvrez nos agents ? Posez-moi une question sur le chatbot site, le cerveau d'entreprise (RAG) ou la prospection B2B.\n\nUn humain : https://wa.me/212691601509");
      return;
    }
    if (/^\/unlink\b/i.test(text)) {
      const existing = await sbGetMeta('agence_channels', `canal=eq.telegram&external_id=eq.${encodeURIComponent(chatId)}&select=id&limit=1`);
      if (existing && existing[0]) await sbWriteMeta('agence_channels', 'DELETE', null, 'id=eq.' + existing[0].id, 'return=minimal');
      await telegramSend(msg.chat.id, "Telegram déconnecté de votre espace Studio Agence. Envoyez /start CODE pour reconnecter.");
      return;
    }

    // ---- Client lié : RAG privé sur les connaissances du tenant ----
    const chan = await sbGetMeta('agence_channels', `canal=eq.telegram&external_id=eq.${encodeURIComponent(chatId)}&select=tenant_id,config&limit=1`);
    if (chan && chan[0]) {
      const tenantId = String(chan[0].tenant_id || (chan[0].config && chan[0].config.tenant_id) || '');
      const tenants = await sbGetMeta('agence_tenants', `id=eq.${tenantId}&select=id,nom_entreprise,secteur,ville,pays,email&limit=1`);
      const tenant = tenants && tenants[0];
      if (tenant) {
        const know = await sbGetMeta('agence_knowledge', `tenant_id=eq.${tenantId}&select=titre,contenu&order=created_at.desc&limit=14`);
        let contexte = '';
        let total = 0;
        for (const k of (know || [])) {
          const bloc = `### ${k.titre || 'Document'}\n${String(k.contenu || '').slice(0, 1800)}\n\n`;
          if (total + bloc.length > 7500) break;
          contexte += bloc; total += bloc.length;
        }
        if (!contexte.trim()) {
          await telegramSend(msg.chat.id, `Votre espace « ${tenant.nom_entreprise} » est bien connecté, mais aucune connaissance n'est encore enregistrée. Ajoutez vos tarifs, votre FAQ ou une page de votre site ici : https://e-booklive.offboard-hub.com/app — puis reposez votre question.`);
          return;
        }
        const systeme = `Tu es l'assistant privé de l'entreprise « ${tenant.nom_entreprise} »${tenant.secteur ? ' (' + tenant.secteur + ')' : ''}${tenant.ville ? ' à ' + tenant.ville : ''}. Tu réponds aux questions de l'équipe ou du dirigeant UNIQUEMENT à partir des connaissances ci-dessous. Si l'information n'y est pas, dis-le clairement et propose de l'ajouter dans l'espace client. Réponds en français ou en darija, en texte simple (pas de Markdown), en 2 à 5 phrases, avec les montants et délais exacts quand ils existent.\n\nCONNAISSANCES DE L'ENTREPRISE :\n${contexte}`;
        const configCerveau = await configAgentTelegram(String(tenant.id || tenantId), 'cerveau_entreprise');
        if (configCerveau) systeme += '\n\nCONSIGNES PERSONNALISEES DU CLIENT : ' + configCerveau;
        const clesByok = await clesByokTelegram(String(tenant.id || tenantId));
        const endpointsByok = await endpointsByokTelegram(String(tenant.id || tenantId));
        const { reply: aiReply } = await answerAI([
          { role: 'system', content: systeme },
          { role: 'user', content: text },
        ], text, clesByok, endpointsByok, 'cerveau');
        await telegramSend(msg.chat.id, aiReply || "Je n'ai pas trouvé l'information dans vos connaissances. Ajoutez-la dans votre espace client : https://e-booklive.offboard-hub.com/app");
        return;
      }
    }

    // ---- Visiteur non lié : Awa commerciale ----
    await recordUnanswered('[Telegram] ' + text, 'telegram', null, { from: chatId, contact_nom: nom });
    if (/^\/help\b/i.test(text)) {
      await telegramSend(msg.chat.id, "Commandes : /start CODE (connecter votre espace client) · /unlink (déconnecter). Sinon, posez votre question sur les agents IA Studio Agence. Un humain : https://wa.me/212691601509");
      return;
    }
    const { reply: aiReply } = await answerAI([
      { role: 'system', content: systemeAwa() + "\nCanal : Telegram. Reponds en 2 a 4 phrases, en francais ou en darija, sans formater en Markdown (texte simple)." },
      { role: 'user', content: text },
    ], text, undefined, undefined, 'awa');
    await telegramSend(msg.chat.id, aiReply || "Merci pour votre message. Un conseiller vous répond rapidement sur WhatsApp : https://wa.me/212691601509");
  } catch (e) { console.error('[telegram] :', e.message); }
}

function runAgentReach(args, timeoutMs) {
  return new Promise((resolve) => {
    try {
      execFile(AGENT_REACH_BIN, args, {
        timeout: timeoutMs || 90000,
        maxBuffer: 6 * 1024 * 1024,
        env: {
          ...process.env,
          HOME: AGENT_REACH_HOME,
          PATH: '/opt/agent-reach/.local/bin:/usr/local/bin:/usr/bin:/bin',
        },
      }, (err, stdout, stderr) => {
        let parsed = null;
        try { parsed = JSON.parse(String(stdout || '').trim()); } catch (_) {}
        if (parsed) return resolve({ ok: true, data: parsed });
        resolve({ ok: false, error: err ? String(err.message || err).slice(0, 300) : 'sortie non JSON', stderr: String(stderr || '').slice(0, 300), stdout: String(stdout || '').slice(0, 500) });
      });
    } catch (e) {
      resolve({ ok: false, error: String(e.message || e) });
    }
  });
}


// ---------------------------------------------------------------------------
//  GOOGLE — OAuth (Gmail / Calendar / Sheets / Drive / Search Console)
// ---------------------------------------------------------------------------
function googleSignState(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', GOOGLE_STATE_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function googleVerifyState(state) {
  try {
    const [payload, sig] = String(state || '').split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', GOOGLE_STATE_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const obj = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!obj.ts || Date.now() - obj.ts > 30 * 60 * 1000) return null;
    return obj;
  } catch (_) { return null; }
}
function googleHtml(title, body) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:Arial,sans-serif;background:#fbf8f0;color:#142033;margin:0;padding:40px 18px}main{max-width:780px;margin:0 auto;background:#fff;border:1px solid #e8dfcc;border-radius:18px;padding:28px}h1{font-family:Georgia,serif;font-size:28px;margin:0 0 12px;color:#0f5c44}p,li{font-size:14px;line-height:1.65;color:#435062}code{background:#f5efe1;border-radius:6px;padding:2px 6px;font-size:12px;word-break:break-all}a.btn{display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;font-weight:800;padding:12px 18px;border-radius:10px;margin:8px 8px 8px 0}.warn{background:#fff6e5;border:1px solid #e6c98b;border-radius:10px;padding:12px;font-size:13px}.ok{background:#e8f3ee;border:1px solid #b9dccd;border-radius:10px;padding:12px;font-size:13px}.err{background:#fdecec;border:1px solid #e9b5b5;border-radius:10px;padding:12px;font-size:13px}</style></head><body><main>${body}</main></body></html>`;
}
async function googleChannel() {
  const rows = await sbGetMeta('agence_channels', 'canal=eq.google&select=*&limit=1');
  return rows && rows[0] ? rows[0] : null;
}
async function googleAccessToken() {
  const row = await googleChannel();
  if (!row) throw new Error('Compte Google non connecté. Ouvrez /google/oauth.');
  let cfg = row.config || {};
  if (cfg.access_token && cfg.expires_at && Date.parse(cfg.expires_at) > Date.now() + 60000) {
    return { token: cfg.access_token, cfg, row };
  }
  if (!cfg.refresh_token) throw new Error('Aucun refresh_token Google. Reconnectez le compte.');
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error('GOOGLE_OAUTH_CLIENT_ID / SECRET manquants.');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: cfg.refresh_token, grant_type: 'refresh_token',
    }).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Rafraîchissement Google échoué : ' + (j.error_description || j.error || r.status));
  cfg = { ...cfg, access_token: j.access_token, expires_at: new Date(Date.now() + (Number(j.expires_in) || 3600) * 1000).toISOString() };
  await sbWriteMeta('agence_channels', 'PATCH', { config: cfg, updated_at: new Date().toISOString() }, 'id=eq.' + row.id, 'return=minimal');
  return { token: cfg.access_token, cfg, row };
}
async function googleApi(method, url, token, body) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (_) { data = { raw: text.slice(0, 200) }; }
  return { ok: r.ok, status: r.status, data };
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
        openrouter: !!OPENROUTER_KEY,
    deepseek: !!DEEPSEEK_KEY,
        gemini: !!GEMINI_KEY,
        supabase: !!SUPABASE_KEY,
        whatsapp: !!(WHATSAPP_TOKEN && WHATSAPP_ID),
      },
    });
  }

  // --- Telegram : webhook bot (Cerveau d'entreprise / support Studio Agence) ---
  if (method === 'POST' && p === '/telegram/webhook') {
    if (TELEGRAM_SECRET && String(req.headers['x-telegram-bot-api-secret-token'] || '') !== TELEGRAM_SECRET) {
      return send(res, 401, { error: 'secret Telegram invalide' });
    }
    const update = await readBody(req);
    send(res, 200, { ok: true });
    handleTelegramUpdate(update).catch((e) => console.error('[telegram] :', e.message));
    return;
  }
  if (method === 'GET' && p === '/telegram/status') {
    return send(res, 200, { token_present: !!TELEGRAM_TOKEN, secret_configured: !!TELEGRAM_SECRET });
  }

  // --- Agent Reach : recherche web / GitHub / YouTube ---
  if (method === 'POST' && p === '/research') {
    if (RESEARCH_KEY && String(req.headers['x-research-key'] || '') !== RESEARCH_KEY) {
      return send(res, 401, { error: 'clé de recherche invalide' });
    }
    try {
      const body = await readBody(req);
      const mode = String(body.mode || 'search').toLowerCase();
      const query = String(body.query || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
      const limit = Math.min(8, Math.max(1, parseInt(body.limit || 5, 10) || 5));
      let args = null;
      if (mode === 'channels') {
        args = ['channels'];
      } else if (mode === 'read') {
        const u = String(body.url || '').trim();
        if (!/^https?:\/\/[^\s]+$/i.test(u)) return send(res, 400, { error: 'URL invalide' });
        args = ['read', u];
      } else if (mode === 'github') {
        const target = String(body.target || query || '').trim().slice(0, 200);
        if (!target) return send(res, 400, { error: 'recherche GitHub vide' });
        const action = body.action === 'read' ? 'read' : 'search';
        args = action === 'read' ? ['github', 'read', target] : ['github', 'search', target, '--limit', String(limit)];
      } else if (mode === 'youtube') {
        const target = String(body.target || query || '').trim().slice(0, 300);
        if (!target) return send(res, 400, { error: 'recherche YouTube vide' });
        const action = body.action === 'read' ? 'read' : 'search';
        args = action === 'read' ? ['youtube', 'read', target] : ['youtube', 'search', target, '--limit', String(limit)];
      } else {
        if (query.length < 2) return send(res, 400, { error: 'requête trop courte' });
        args = ['web', 'search', query, '--limit', String(limit)];
      }
      const out = await runAgentReach(args, 90000);
      if (!out.ok) return send(res, 502, { ok: false, mode, error: out.error, stderr: out.stderr });
      return send(res, 200, { ok: true, mode, backend: 'agent-reach', data: out.data });
    } catch (e) {
      console.error('[research] :', e.message);
      return send(res, 500, { ok: false, error: 'recherche indisponible' });
    }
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
    const { reply, provider, error } = await answerAI(messages, text, undefined, undefined, 'chat');
    if (!reply) {
      await recordUnanswered(text, 'chat');
      return send(res, 502, { error: 'aucun fournisseur IA disponible', detail: error });
    }
    return send(res, 200, { reply, provider });
  }


  // ======================== META / INSTAGRAM ========================
  if (method === 'GET' && (p === '/meta' || p === '/meta/')) {
    const okConfig = !!(META_APP_ID && META_APP_SECRET);
    const body = `<h1>Studio Agence · Connexion Meta</h1>
      ${okConfig ? '<div class="ok">App Meta configurée : vous pouvez générer le token en cliquant ci-dessous.</div>' : '<div class="warn"><strong>Configuration incomplète.</strong> Ajoutez <code>META_APP_ID</code> et <code>META_APP_SECRET</code> dans <code>/opt/e-booklive/.env</code> puis redémarrez le relais.</div>'}
      <p>Cette page sert à <strong>générer le token Instagram/Facebook</strong> via l’OAuth Meta et à l’enregistrer dans Supabase (chiffré côté serveur, jamais exposé).</p>
      <p><a class="btn" href="/meta/connect?mode=unified&tenant_slug=studio-agence&agent_key=instagram_dm">Générer le token — Unified Login (nouvelles apps)</a><a class="btn" href="/meta/connect?mode=instagram&tenant_slug=studio-agence&agent_key=instagram_dm">Instagram Login (anciennes apps)</a><a class="btn" style="background:#142033" href="/meta/connect?mode=facebook&tenant_slug=studio-agence&agent_key=instagram_dm">Facebook Login (Page + Instagram)</a><a class="btn" style="background:#5b6878" href="/meta/status">Voir l’état (JSON)</a></p>
      <p><strong>Unified Login</strong> (recommandé pour les apps créées récemment) : renseignez <code>META_CONFIG_ID</code> (Meta for Developers → Use cases → Manage messaging &amp; content on Instagram → Customize → API setup with Unified login → Create new configuration → Use this configuration → copier le <code>config_id</code>). <strong>Instagram Login</strong> : ancien flux, uniquement si l’écran « API setup with Instagram login » existe encore. <strong>Facebook Login</strong> : Page + compte Instagram Professionnel lié.</p>
      <p><strong>Instagram Login</strong> : renseignez <code>META_INSTAGRAM_APP_ID</code> et <code>META_INSTAGRAM_APP_SECRET</code> (Meta for Developers → Instagram → API setup with Instagram login). <strong>Facebook Login</strong> : <code>META_APP_ID</code> + <code>META_APP_SECRET</code> et une Page Facebook avec un compte Instagram Professionnel lié.</p>
      <h2 style="font-size:18px;color:#142033">URLs à coller dans Meta for Developers</h2>
      <ul>
        <li><strong>Valid OAuth Redirect URIs</strong> : <code>${META_BASE}/meta/callback</code></li>
        <li><strong>Deauthorize Callback URL</strong> : <code>${META_BASE}/meta/deauthorize</code></li>
        <li><strong>Data Deletion Callback URL</strong> : <code>${META_BASE}/meta/data-deletion</code></li>
        <li><strong>Data Deletion Instructions URL</strong> : <code>${META_BASE}/meta/data-deletion-instructions</code></li>
        <li><strong>Webhook Callback URL</strong> : <code>${META_BASE}/meta/webhook</code></li>
        <li><strong>App Domains</strong> : <code>e-booklive.offboard-hub.com</code></li>
        <li><strong>Privacy Policy URL</strong> : <code>${META_BASE}/confidentialite</code> · <strong>Terms</strong> : <code>${META_BASE}/cgv</code></li>
      </ul>
      <p>Le <strong>verify token</strong> du webhook est celui déjà utilisé par WhatsApp (variable <code>WHATSAPP_VERIFY_TOKEN</code> de <code>relay.service</code>).</p>
      <p>Permissions demandées : <code>${META_SCOPES.replace(/,/g, '</code> <code>')}</code></p>
      <p>Prérequis : compte Instagram <strong>Professionnel</strong> relié à une Page Facebook, et l’app Meta en mode Développement ou Live avec les permissions accordées.</p>`;
    return metaSendHtml(res, 200, metaHtml('Studio Agence · Connexion Meta', body));
  }

  if (method === 'GET' && p === '/meta/status') {
    let instagram = { connected: false };
    try {
      const chs = await sbGetMeta('agence_channels', 'canal=eq.instagram&select=statut,config,external_id,updated_at&limit=1');
      const c = chs && chs[0];
      if (c) instagram = {
        connected: c.statut === 'actif' && !!(c.config && (c.config.access_token || c.config.page_access_token)),
        username: (c.config && c.config.ig_username) || null,
        ig_user_id: c.external_id || null,
        provider: (c.config && c.config.provider) || null,
        subscribed: !!(c.config && c.config.subscribed),
        token_expires_at: (c.config && c.config.token_expires_at) || null,
        connected_at: (c.config && c.config.connected_at) || c.updated_at || null,
      };
    } catch (_) {}
    return send(res, 200, {
      meta: {
        instagram,
        app_id_configured: !!META_APP_ID,
        app_secret_configured: !!META_APP_SECRET,
        verify_token_configured: !!META_VERIFY_TOKEN,
        facebook_login_configured: !!(META_APP_ID && META_APP_SECRET),
        instagram_login_configured: !!(META_IG_APP_ID && META_IG_APP_SECRET),
        unified_login_configured: !!(META_APP_ID && META_APP_SECRET && META_CONFIG_ID),
        config_id_present: !!META_CONFIG_ID,
        redirect_uri: META_REDIRECT_URI,
        scopes_facebook: META_SCOPES.split(','),
        scopes_instagram: META_IG_SCOPES.split(','),
        urls: {
          connect: META_BASE + '/meta/connect',
          callback: META_BASE + '/meta/callback',
          deauthorize: META_BASE + '/meta/deauthorize',
          data_deletion: META_BASE + '/meta/data-deletion',
          data_deletion_instructions: META_BASE + '/meta/data-deletion-instructions',
          webhook: META_BASE + '/meta/webhook',
        },
      },
    });
  }

  if (method === 'GET' && p === '/meta/connect') {
    try {
      const mode = url.searchParams.get('mode') || ((META_CONFIG_ID && META_APP_ID && META_APP_SECRET) ? 'unified' : ((META_IG_APP_ID && META_IG_APP_SECRET) ? 'instagram' : 'facebook'));
      const slug = url.searchParams.get('tenant_slug') || AGENCE_SLUG;
      const agentKey = url.searchParams.get('agent_key') || 'instagram_dm';
      if (!['instagram_dm', 'whatsapp', 'chatbot_site'].includes(agentKey)) {
        return metaSendHtml(res, 400, metaHtml('Agent invalide', '<h1>Agent invalide</h1><p>Agent attendu : instagram_dm.</p>'));
      }
      if (mode === 'unified') {
        if (!META_APP_ID || !META_APP_SECRET || !META_CONFIG_ID) {
          return metaSendHtml(res, 503, metaHtml('Unified Login incomplet', `<h1>Unified Login incomplet</h1><div class="warn">Ajoutez <code>META_APP_ID</code>, <code>META_APP_SECRET</code> et <code>META_CONFIG_ID</code> dans <code>/opt/e-booklive/.env</code>, puis <code>systemctl restart relay</code>.<br><br>Le <strong>config_id</strong> se trouve dans Meta for Developers → Use cases → <em>Manage messaging &amp; content on Instagram</em> → Customize → <em>API setup with Unified login</em> → <em>Create new configuration</em> → <em>Use this configuration</em>.</div><p><a class="btn" href="/meta/">Retour</a></p>`));
        }
        const { tenant, agent } = await ensureAgenceAgent(slug, agentKey, 'Instagram DM & commentaires');
        const state = signMetaState({ t: tenant.id, a: agent.id, k: agentKey, s: slug, m: 'unified', ts: Date.now() });
        const auth = new URL('https://www.facebook.com/dialog/oauth');
        auth.searchParams.set('client_id', META_APP_ID);
        auth.searchParams.set('config_id', META_CONFIG_ID);
        auth.searchParams.set('redirect_uri', META_REDIRECT_URI);
        auth.searchParams.set('response_type', 'code');
        auth.searchParams.set('display', 'popup');
        auth.searchParams.set('prompt', 'login');
        auth.searchParams.set('state', state);
        res.writeHead(302, { Location: auth.toString(), 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (mode === 'instagram') {
        if (!META_IG_APP_ID || !META_IG_APP_SECRET) {
          return metaSendHtml(res, 503, metaHtml('Instagram Login incomplet', `<h1>Instagram Login incomplet</h1><div class="warn">Ajoutez <code>META_INSTAGRAM_APP_ID</code> et <code>META_INSTAGRAM_APP_SECRET</code> dans <code>/opt/e-booklive/.env</code>, puis <code>systemctl restart relay</code>. Ils se trouvent dans Meta for Developers → Instagram → API setup with Instagram login.</div><p><a class="btn" href="/meta/">Retour</a></p>`));
        }
        const { tenant, agent } = await ensureAgenceAgent(slug, agentKey, 'Instagram DM & commentaires');
        const state = signMetaState({ t: tenant.id, a: agent.id, k: agentKey, s: slug, m: 'instagram', ts: Date.now() });
        const auth = new URL('https://www.instagram.com/oauth/authorize');
        auth.searchParams.set('client_id', META_IG_APP_ID);
        auth.searchParams.set('redirect_uri', META_REDIRECT_URI);
        auth.searchParams.set('response_type', 'code');
        auth.searchParams.set('scope', META_IG_SCOPES);
        auth.searchParams.set('state', state);
        res.writeHead(302, { Location: auth.toString(), 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (!META_APP_ID || !META_APP_SECRET) {
        return metaSendHtml(res, 503, metaHtml('Configuration Meta incomplète', `<h1>Configuration Meta incomplète</h1><div class="warn">Ajoutez <code>META_APP_ID</code> et <code>META_APP_SECRET</code> dans <code>/opt/e-booklive/.env</code>, puis <code>systemctl restart relay</code>.</div><p><a class="btn" href="/meta/">Retour</a></p>`));
      }
      const { tenant, agent } = await ensureAgenceAgent(slug, agentKey, agentKey === 'instagram_dm' ? 'Instagram DM & commentaires' : agentKey);
      const state = signMetaState({ t: tenant.id, a: agent.id, k: agentKey, s: slug, m: 'facebook', ts: Date.now() });
      const auth = new URL('https://www.facebook.com/v20.0/dialog/oauth');
      auth.searchParams.set('client_id', META_APP_ID);
      auth.searchParams.set('redirect_uri', META_REDIRECT_URI);
      auth.searchParams.set('state', state);
      auth.searchParams.set('scope', META_SCOPES);
      auth.searchParams.set('response_type', 'code');
      res.writeHead(302, { Location: auth.toString(), 'Cache-Control': 'no-store' });
      return res.end();
    } catch (e) {
      console.error('[meta] connect :', e.message);
      return metaSendHtml(res, 500, metaHtml('Erreur Meta', `<h1>Erreur de connexion</h1><div class="warn">${String(e.message).replace(/</g, '&lt;')}</div><p><a class="btn" href="/meta/">Retour</a></p>`));
    }
  }

  if (method === 'GET' && p === '/meta/callback') {
    const redirectError = (msg) => {
      const u = META_BASE + '/studio-agence/meta.html?status=error&reason=' + encodeURIComponent(String(msg).slice(0, 300));
      res.writeHead(302, { Location: u }); return res.end();
    };
    try {
      const err = url.searchParams.get('error_description') || url.searchParams.get('error');
      if (err) return redirectError(err);
      const code = url.searchParams.get('code');
      if (!code) return redirectError('code OAuth manquant');
      const st = verifyMetaState(url.searchParams.get('state'));
      if (!st) return redirectError('state OAuth invalide ou expiré');
      const redirect = META_BASE + '/studio-agence/meta.html?status=success';
      if (st.m === 'unified') {
        if (!META_APP_ID || !META_APP_SECRET || !META_CONFIG_ID) throw new Error('META_APP_ID / META_APP_SECRET / META_CONFIG_ID manquants');
        // 1) code -> Business Integration System User access token (Graph v27, sans redirect_uri)
        const ur = await fetch(`${META_GRAPH}/oauth/access_token?` + new URLSearchParams({ client_id: META_APP_ID, client_secret: META_APP_SECRET, code }).toString());
        const uj = await ur.json().catch(() => ({}));
        if (!ur.ok || !uj.access_token) throw new Error('échange code Unified Login: ' + ((uj.error && uj.error.message) || 'refusé par Meta'));
        const token = uj.access_token;
        let expiresAt = uj.expires_in ? new Date(Date.now() + Number(uj.expires_in) * 1000).toISOString() : null;
        // 2) business + comptes Instagram partagés
        const me = await metaGraph('/me?fields=client_business_id', token);
        const igs = await metaGraph('/me/assigned_instagram_accounts?fields=id,username', token);
        const ig = (igs.data || [])[0];
        if (!ig || !ig.id) throw new Error('aucun compte Instagram professionnel partagé avec l’app (assigned_instagram_accounts vide)');
        let username = ig.username || '';
        let name = '';
        try { const d = await metaGraph(`/${ig.id}?fields=id,username,name,followers_count,profile_picture_url`, token); username = d.username || username; name = d.name || ''; } catch (_) {}
        // 3) abonner le compte Instagram aux webhooks (best effort)
        let subscribed = false;
        try {
          await metaGraph(`/${ig.id}/subscribed_apps`, token, { method: 'POST', body: { subscribed_fields: 'messages,messaging_postbacks,message_reactions,comments,mentions' } });
          subscribed = true;
        } catch (e) { console.error('[meta] subscribe IG unified :', e.message); }
        const config = {
          provider: 'unified_login', meta_user_id: String(ig.id),
          client_business_id: String(me.client_business_id || ''),
          ig_user_id: String(ig.id), ig_username: username, ig_name: name,
          access_token: token, token_type: uj.token_type || 'business_integration_system_user',
          token_expires_at: expiresAt, config_id: META_CONFIG_ID,
          scopes: UNIFIED_SCOPES.split(','), subscribed, connected_at: new Date().toISOString(),
        };
        const row = { tenant_id: st.t, agent_id: st.a, canal: 'instagram', external_id: String(ig.id), config, statut: 'actif' };
        const saved = await sbWriteMeta('agence_channels', 'POST', row, 'on_conflict=tenant_id,agent_id,canal', 'resolution=merge-duplicates,return=representation');
        if (!saved.ok) throw new Error('enregistrement Supabase: ' + (saved.text || saved.error || 'échec'));
        const u = redirect + '&ig=' + encodeURIComponent(username || ig.id) + '&mode=unified';
        res.writeHead(302, { Location: u, 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (st.m === 'instagram') {
        if (!META_IG_APP_ID || !META_IG_APP_SECRET) throw new Error('META_INSTAGRAM_APP_ID / META_INSTAGRAM_APP_SECRET manquants');
        // 1) code -> token court (Instagram Login)
        const tr = await fetch('https://api.instagram.com/oauth/access_token', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: META_IG_APP_ID, client_secret: META_IG_APP_SECRET, grant_type: 'authorization_code', redirect_uri: META_REDIRECT_URI, code }).toString(),
        });
        const tj = await tr.json().catch(() => ({}));
        if (!tr.ok || !tj.access_token) throw new Error('échange code Instagram: ' + ((tj.error_message || (tj.error && tj.error.message)) || 'refusé par Meta'));
        let token = tj.access_token;
        let expiresAt = null;
        // 2) token long (60 jours)
        try {
          const lr = await fetch('https://graph.instagram.com/access_token?' + new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: META_IG_APP_SECRET, access_token: token }).toString());
          const lj = await lr.json().catch(() => ({}));
          if (lj.access_token) { token = lj.access_token; if (lj.expires_in) expiresAt = new Date(Date.now() + Number(lj.expires_in) * 1000).toISOString(); }
        } catch (e) { console.error('[meta] long token IG :', e.message); }
        // 3) profil Instagram
        const prof = await igApi('/me?fields=id,username,name,profile_picture_url,followers_count', token);
        const igId = String(prof.id || tj.user_id || '');
        if (!igId) throw new Error('identifiant Instagram introuvable');
        const config = {
          provider: 'instagram_login', meta_user_id: igId,
          ig_user_id: igId, ig_username: prof.username || '', ig_name: prof.name || '',
          access_token: token, token_expires_at: expiresAt,
          scopes: META_IG_SCOPES.split(','), connected_at: new Date().toISOString(),
        };
        const row = { tenant_id: st.t, agent_id: st.a, canal: 'instagram', external_id: igId, config, statut: 'actif' };
        const saved = await sbWriteMeta('agence_channels', 'POST', row, 'on_conflict=tenant_id,agent_id,canal', 'resolution=merge-duplicates,return=representation');
        if (!saved.ok) throw new Error('enregistrement Supabase: ' + (saved.text || saved.error || 'échec'));
        const u = redirect + '&ig=' + encodeURIComponent(prof.username || igId) + '&mode=instagram';
        res.writeHead(302, { Location: u, 'Cache-Control': 'no-store' });
        return res.end();
      }
      // 1) code -> token court
      const shortRes = await fetch(`${META_GRAPH}/oauth/access_token?` + new URLSearchParams({ client_id: META_APP_ID, client_secret: META_APP_SECRET, redirect_uri: META_REDIRECT_URI, code }).toString());
      const shortJson = await shortRes.json().catch(() => ({}));
      if (!shortRes.ok || !shortJson.access_token) throw new Error('échange code: ' + (shortJson.error && shortJson.error.message || 'refusé par Meta'));
      // 2) token long (60 jours)
      const longRes = await fetch(`${META_GRAPH}/oauth/access_token?` + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: META_APP_ID, client_secret: META_APP_SECRET, fb_exchange_token: shortJson.access_token }).toString());
      const longJson = await longRes.json().catch(() => ({}));
      const userToken = longJson.access_token || shortJson.access_token;
      const expiresAt = longJson.expires_in ? new Date(Date.now() + Number(longJson.expires_in) * 1000).toISOString() : null;
      // 3) pages + compte Instagram lié
      const me = await metaGraph('/me?fields=id,name', userToken);
      const accounts = await metaGraph('/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name}&limit=100', userToken);
      const page = (accounts.data || []).find((x) => x.instagram_business_account && x.instagram_business_account.id);
      if (!page) throw new Error('aucune Page Facebook avec un compte Instagram Professionnel lié');
      const ig = page.instagram_business_account;
      let igInfo = { id: ig.id, username: ig.username || '', name: ig.name || '' };
      try { const d = await metaGraph(`/${ig.id}?fields=id,username,name,followers_count,profile_picture_url`, page.access_token || userToken); igInfo = Object.assign(igInfo, d); } catch (_) {}
      // 4) abonner la Page au webhook (messages, commentaires, mentions)
      let subscribed = false;
      try {
        await metaGraph(`/${page.id}/subscribed_apps`, page.access_token || userToken, { method: 'POST', body: { subscribed_fields: 'messages,messaging_postbacks,message_reactions,comments,mentions' } });
        subscribed = true;
      } catch (e) { console.error('[meta] subscribe page :', e.message); }
      // 5) enregistrer le canal
      const config = {
        provider: 'meta', meta_user_id: String(me.id || ''), meta_user_name: me.name || '',
        ig_user_id: String(ig.id), ig_username: igInfo.username || '', ig_name: igInfo.name || '',
        page_id: String(page.id), page_name: page.name || '',
        page_access_token: page.access_token || userToken,
        user_access_token: userToken, token_expires_at: expiresAt,
        scopes: META_SCOPES.split(','), subscribed, connected_at: new Date().toISOString(),
      };
      const row = { tenant_id: st.t, agent_id: st.a, canal: 'instagram', external_id: String(ig.id), config, statut: 'actif' };
      const saved = await sbWriteMeta('agence_channels', 'POST', row, 'on_conflict=tenant_id,agent_id,canal', 'resolution=merge-duplicates,return=representation');
      if (!saved.ok) throw new Error('enregistrement Supabase: ' + (saved.text || saved.error || 'échec'));
      const u = redirect + '&ig=' + encodeURIComponent(igInfo.username || ig.id) + '&page=' + encodeURIComponent(page.name || '');
      res.writeHead(302, { Location: u, 'Cache-Control': 'no-store' });
      return res.end();
    } catch (e) {
      console.error('[meta] callback :', e.message);
      return redirectError(e.message);
    }
  }

  if (method === 'POST' && p === '/meta/deauthorize') {
    try {
      const raw = await readRawBody(req);
      const params = new URLSearchParams(raw);
      const payload = parseSignedRequest(params.get('signed_request'));
      const removed = await revokeMetaUser(payload && payload.user_id);
      return send(res, 200, { ok: true, removed: removed.removed });
    } catch (e) { console.error('[meta] deauthorize :', e.message); return send(res, 200, { ok: true }); }
  }

  if (method === 'POST' && p === '/meta/data-deletion') {
    try {
      const raw = await readRawBody(req);
      const params = new URLSearchParams(raw);
      const payload = parseSignedRequest(params.get('signed_request'));
      const userId = String((payload && payload.user_id) || '');
      const code = 'SA-' + crypto.randomBytes(6).toString('hex').toUpperCase();
      await sbWriteMeta('agence_meta_deletions', 'POST', { meta_user_id: userId, confirmation_code: code, statut: 'recu' }, null, 'return=minimal');
      const removed = await revokeMetaUser(userId);
      await sbWriteMeta('agence_meta_deletions', 'PATCH', { statut: 'traite', processed_at: new Date().toISOString() }, 'confirmation_code=eq.' + code, 'return=minimal');
      return send(res, 200, { url: META_BASE + '/meta/data-deletion-status?code=' + code, confirmation_code: code });
    } catch (e) { console.error('[meta] data-deletion :', e.message); return send(res, 500, { error: 'suppression impossible' }); }
  }

  if (method === 'GET' && p === '/meta/data-deletion-status') {
    const code = url.searchParams.get('code') || '';
    const rows = code ? await sbGetMeta('agence_meta_deletions', 'confirmation_code=eq.' + encodeURIComponent(code) + '&select=confirmation_code,statut,created_at,processed_at&limit=1') : null;
    const row = rows && rows[0];
    const body = `<h1>Suppression des données — Studio Agence</h1>${row ? `<div class="ok">Code de confirmation : <strong>${row.confirmation_code}</strong><br>Statut : <strong>${row.statut}</strong>${row.processed_at ? ' · traité le ' + row.processed_at : ''}<br>Les tokens et canaux associés à votre compte Meta ont été retirés de notre base.</div>` : '<div class="warn">Code de confirmation introuvable.</div>'}<p>Pour toute question : WhatsApp +212 691 601 509 ou bonjour@e-booklive.offboard-hub.com.</p><p><a class="btn" href="/meta/data-deletion-instructions">Comment demander la suppression</a></p>`;
    return metaSendHtml(res, 200, metaHtml('Suppression des données — Studio Agence', body));
  }

  if (method === 'GET' && p === '/meta/data-deletion-instructions') {
    const body = `<h1>Comment supprimer vos données</h1>
      <p>Studio Agence (e-booklive) traite les données nécessaires aux agents IA : messages, contacts, tokens de canaux (Instagram, WhatsApp).</p>
      <ol><li>Révoquez l’accès de l’application depuis <strong>Facebook → Paramètres → Applications et sites web</strong> (ou Instagram → Applications).</li><li>Ou écrivez-nous sur WhatsApp <strong>+212 691 601 509</strong> avec le nom de votre entreprise et le compte concerné.</li><li>Vous pouvez aussi nous écrire à <strong>bonjour@e-booklive.offboard-hub.com</strong>.</li></ol>
      <p>Nous supprimons les tokens, canaux connectés et conversations associées sous 30 jours, et vous confirmons par e-mail. Les données de facturation sont conservées selon les obligations légales.</p>
      <p>Callback technique Meta : <code>${META_BASE}/meta/data-deletion</code></p>`;
    return metaSendHtml(res, 200, metaHtml('Suppression des données — Studio Agence', body));
  }

  if (method === 'GET' && p === '/meta/webhook') {
    if (META_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === META_VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(url.searchParams.get('hub.challenge') || '');
    }
    return send(res, 403, { error: 'verify_token invalide' });
  }

  if (method === 'POST' && p === '/meta/webhook') {
    const raw = await readRawBody(req);
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch (_) {}
    if (META_SECRET) {
      const sig = req.headers['x-hub-signature-256'] || '';
      const expected = 'sha256=' + crypto.createHmac('sha256', META_SECRET).update(raw).digest('hex');
      const a = Buffer.from(String(sig)), b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return send(res, 401, { error: 'signature Meta invalide' });
      }
    }
    send(res, 200, { status: 'received' });
    traiterMetaWebhook(body).catch((e) => console.error('[meta] webhook :', e.message));
    return;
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
    const raw = await readRawBody(req);
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch (_) {}
    const waSecret = ENV.WHATSAPP_APP_SECRET || META_APP_SECRET || '';
    if (waSecret) {
      const sig = String(req.headers['x-hub-signature-256'] || '');
      const expected = 'sha256=' + crypto.createHmac('sha256', waSecret).update(raw).digest('hex');
      const a = Buffer.from(sig), b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return send(res, 401, { error: 'signature WhatsApp invalide' });
      }
    }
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
               { role: 'user', content: text }], text, undefined, undefined, 'whatsapp');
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


  // -------------------------------------------------------------------------
  //  GOOGLE — OAuth + API + Search Console
  // -------------------------------------------------------------------------
  if (method === 'GET' && (p === '/google' || p === '/google/oauth' || p === '/google/connect')) {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      return googleSend(res, 503, googleHtml('Google OAuth non configuré', '<h1>Google OAuth non configuré</h1><div class="warn">Ajoutez <code>GOOGLE_OAUTH_CLIENT_ID</code> et <code>GOOGLE_OAUTH_CLIENT_SECRET</code> dans <code>/opt/e-booklive/.env</code>.</div>'));
    }
    const mode = (url.searchParams.get('mode') || 'home').toLowerCase() === 'callback' ? 'callback' : 'home';
    const redirectUri = mode === 'callback' ? GOOGLE_REDIRECT_CALLBACK : GOOGLE_REDIRECT_HOME;
    const tenant = (url.searchParams.get('tenant') || 'studio-agence').trim();
    const state = googleSignState({ ts: Date.now(), tenant, redirect_uri: redirectUri, mode });
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.searchParams.set('client_id', GOOGLE_CLIENT_ID);
    auth.searchParams.set('redirect_uri', redirectUri);
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('scope', GOOGLE_SCOPES);
    auth.searchParams.set('access_type', 'offline');
    auth.searchParams.set('prompt', 'consent');
    auth.searchParams.set('include_granted_scopes', 'true');
    auth.searchParams.set('state', state);
    res.writeHead(302, { Location: auth.toString(), 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (method === 'GET' && p === '/google/callback') {
    const err = url.searchParams.get('error');
    if (err) {
      return googleSend(res, 400, googleHtml('Connexion Google refusée', `<h1>Connexion Google refusée</h1><div class="err">${escapeHtml(err)} : ${escapeHtml(url.searchParams.get('error_description') || '')}</div><p><a class="btn" href="/google/oauth">Réessayer</a></p>`));
    }
    const st = googleVerifyState(url.searchParams.get('state'));
    if (!st) return googleSend(res, 400, googleHtml('État OAuth invalide', '<h1>État OAuth invalide ou expiré</h1><p>Recommencez la connexion depuis <a href="/google/oauth">/google/oauth</a>.</p>'));
    const code = url.searchParams.get('code') || '';
    if (!code) return googleSend(res, 400, googleHtml('Code manquant', '<h1>Code OAuth manquant</h1>'));
    try {
      const tr = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
          redirect_uri: st.redirect_uri, grant_type: 'authorization_code',
        }).toString(),
      });
      const tj = await tr.json().catch(() => ({}));
      if (!tr.ok || !tj.access_token) throw new Error(tj.error_description || tj.error || ('HTTP ' + tr.status));
      let email = '', sub = '';
      try {
        const ui = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + tj.access_token } });
        const uj = await ui.json();
        email = String(uj.email || ''); sub = String(uj.sub || '');
      } catch (_) {}
      const tenants = await sbGetMeta('agence_tenants', `slug=eq.${encodeURIComponent(st.tenant || 'studio-agence')}&select=id,nom_entreprise&limit=1`);
      const tenant = tenants && tenants[0];
      if (!tenant) throw new Error('Espace Studio Agence introuvable : ' + st.tenant);
      const config = {
        provider: 'google',
        email, sub,
        scopes: GOOGLE_SCOPES,
        access_token: tj.access_token,
        refresh_token: tj.refresh_token || '',
        token_type: tj.token_type || 'Bearer',
        expires_at: new Date(Date.now() + (Number(tj.expires_in) || 3600) * 1000).toISOString(),
        connected_at: new Date().toISOString(),
        redirect_uri: st.redirect_uri,
      };
      const existing = await sbGetMeta('agence_channels', `tenant_id=eq.${tenant.id}&canal=eq.google&select=id&limit=1`);
      if (existing && existing[0]) {
        await sbWriteMeta('agence_channels', 'PATCH', { external_id: email || sub, config, statut: 'actif', updated_at: new Date().toISOString() }, 'id=eq.' + existing[0].id, 'return=minimal');
      } else {
        await sbWriteMeta('agence_channels', 'POST', { tenant_id: tenant.id, canal: 'google', external_id: email || sub, config, statut: 'actif' }, '', 'return=representation');
      }
      return googleSend(res, 200, googleHtml('Google connecté ✅', `<h1>Google connecté ✅</h1><div class="ok"><strong>${escapeHtml(email || st.tenant)}</strong> est connecté à Studio Agence.<br>Gmail, Calendar, Sheets, Drive et Search Console sont autorisés.</div>
        <p><a class="btn" href="/google/verify">Tester les API Google</a><a class="btn" href="/google/search-console">Indexer le sitemap (Search Console)</a><a class="btn" href="/studio-agence/meta.html" style="background:#0b3b2e">Retour Studio Agence</a></p>
        <p style="font-size:12px;color:#7c8794">Les jetons sont stockés côté serveur (chiffrés par accès restreint) et ne sont jamais exposés au navigateur. Vous pouvez révoquer l’accès depuis <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener">myaccount.google.com/permissions</a>.</p>`));
    } catch (e) {
      return googleSend(res, 500, googleHtml('Échec connexion Google', `<h1>Échec de la connexion Google</h1><div class="err">${escapeHtml(e.message)}</div><p><a class="btn" href="/google/oauth">Réessayer</a></p><p style="font-size:12px">Vérifiez que le redirect URI <code>${escapeHtml(st.redirect_uri)}</code> est autorisé dans Google Cloud (ou utilisez <code>/google/oauth?mode=callback</code>).</p>`));
    }
  }
  if (method === 'GET' && p === '/google/status') {
    const row = await googleChannel();
    const cfg = (row && row.config) || {};
    return send(res, 200, {
      configured: !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET),
      connected: !!(row && row.statut === 'actif' && cfg.refresh_token),
      email: cfg.email || null,
      scopes: cfg.scopes || null,
      connected_at: cfg.connected_at || null,
      expires_at: cfg.expires_at || null,
      redirect_uri_registered: GOOGLE_REDIRECT_HOME,
      redirect_uri_callback: GOOGLE_REDIRECT_CALLBACK,
      privacy_policy: 'https://e-booklive.offboard-hub.com/confidentialite',
      oauth_url: '/google/oauth',
      search_console_url: '/google/search-console',
    });
  }
  if ((method === 'GET' || method === 'POST') && (p === '/google/verify' || p === '/google/test')) {
    try {
      const { token, cfg } = await googleAccessToken();
      const checks = {};
      const run = async (name, url) => {
        try { const r = await googleApi('GET', url, token); checks[name] = r.ok ? { ok: true, data: r.data } : { ok: false, status: r.status, error: (r.data && (r.data.error && (r.data.error.message || r.data.error.status))) || ('HTTP ' + r.status) }; }
        catch (e) { checks[name] = { ok: false, error: e.message }; }
      };
      await Promise.all([
        run('gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/profile'),
        run('calendar', 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1'),
        run('drive', 'https://www.googleapis.com/drive/v3/about?fields=user'),
        run('search_console_sites', 'https://www.googleapis.com/webmasters/v3/sites'),
      ]);
      return send(res, 200, { ok: true, email: cfg.email, checks });
    } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
  }
  if ((method === 'GET' || method === 'POST') && (p === '/google/search-console' || p === '/google/index')) {
    try {
      const { token, cfg } = await googleAccessToken();
      const sitesRes = await googleApi('GET', 'https://www.googleapis.com/webmasters/v3/sites', token);
      if (!sitesRes.ok) {
        return send(res, 400, { ok: false, step: 'sites', status: sitesRes.status, error: (sitesRes.data && sitesRes.data.error && sitesRes.data.error.message) || 'Search Console API refusée', hint: 'Vérifiez que la Search Console API est activée et que le domaine est vérifié dans Search Console avec ce compte Google.' });
      }
      const sites = (sitesRes.data && sitesRes.data.siteEntry ? sitesRes.data.siteEntry : []).map((s) => s.siteUrl);
      const wanted = ['https://e-booklive.offboard-hub.com/', 'sc-domain:e-booklive.offboard-hub.com'];
      const targets = sites.filter((s) => wanted.includes(s) || String(s).includes('e-booklive.offboard-hub.com'));
      const results = [];
      for (const site of targets) {
        const sm = await googleApi('PUT', `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/sitemaps/${encodeURIComponent(GOOGLE_SITEMAP)}`, token);
        results.push({ site, submitted: sm.ok, status: sm.status, error: sm.ok ? null : ((sm.data && sm.data.error && sm.data.error.message) || 'échec') });
      }
      return send(res, 200, {
        ok: true, email: cfg.email || null, sites, matched_sites: targets, sitemap: GOOGLE_SITEMAP,
        submitted: results, needs_verification: targets.length === 0,
        hint: targets.length === 0 ? 'Aucune propriété e-booklive vérifiée dans Search Console. Ajoutez et vérifiez https://e-booklive.offboard-hub.com/ (ou sc-domain:e-booklive.offboard-hub.com) dans Google Search Console avec ce compte Google, puis relancez.' : null,
      });
    } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
  }

  return send(res, 404, { error: 'route inconnue' });
});

server.listen(PORT, HOST, () => {
  console.log('[relay] démarré sur ' + HOST + ':' + PORT +
    ' | openrouter=' + (OPENROUTER_KEY ? 'ok' : 'absent') +
    ' deepseek=' + (DEEPSEEK_KEY ? 'ok' : 'absent') +

    ' gemini=' + (GEMINI_KEY ? 'ok' : 'absent') +
    ' supabase=' + (SUPABASE_KEY ? 'ok' : 'absent') +
    ' whatsapp=' + ((WHATSAPP_TOKEN && WHATSAPP_ID) ? 'ok' : 'absent'));
});

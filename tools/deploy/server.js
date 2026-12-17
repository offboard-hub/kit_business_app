'use strict';
/*
 * Serveur statique e-booklive (Flutter web) — port 3000.
 * Réplique fidèlement le comportement de netlify.toml :
 *  - réécritures d'URL propres (/boutique -> /boutique.html …)
 *  - repli SPA (route inconnue -> index.html)
 *  - en-têtes de sécurité / CSP / X-Robots-Tag / Cache-Control identiques.
 * Ne modifie AUCUN contenu du site : il sert build/web tel quel.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = '/var/www/e-booklive';
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '127.0.0.1';

// Charge les secrets d'authentification admin (fichier hors dépôt, 640 root:www-data).
(function chargerEnvAdmin() {
  try {
    const brut = fs.readFileSync('/opt/e-booklive/admin-auth.env', 'utf8');
    for (const ligne of brut.split(/\r?\n/)) {
      const m = ligne.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!process.env[m[1]]) process.env[m[1]] = v;
    }
  } catch (_) {}
})();

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.paddle.com https://meet.jit.si https://meet.e-booklive.offboard-hub.com https://www.gstatic.com https://youcanpay.com https://*.youcanpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com https://fonts.youcan.shop; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.paddle.com https://sandbox-api.paddle.com https://meet.jit.si wss://meet.jit.si https://meet.e-booklive.offboard-hub.com wss://meet.e-booklive.offboard-hub.com https://www.gstatic.com https://fonts.gstatic.com https://youcanpay.com https://*.youcanpay.com https://n8n.e-booklive.offboard-hub.com; frame-src 'self' https://live.e-booklive.offboard-hub.com https://meet.jit.si https://meet.e-booklive.offboard-hub.com https://*.paddle.com https://youcanpay.com https://*.youcanpay.com; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' https://*.supabase.co https://youcanpay.com https://*.youcanpay.com; frame-ancestors 'self'";

const PERMISSIONS_POLICY = 'camera=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), microphone=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), display-capture=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), fullscreen=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com")';

const REWRITES = new Map([
  ['/boutique', '/boutique.html'],
  ['/studio-agence', '/studio-agence/index.html'],
  ['/studio-agence/', '/studio-agence/index.html'],
  ['/app', '/app/index.html'],
  ['/app/', '/app/index.html'],
  ['/guide', '/guide.html'],
  ['/ebook-maroc', '/ebook-maroc.html'],
  ['/ebook-africa', '/ebook-africa.html'],
  ['/ebook-africa/cv', '/ebook-africa/cv.html'],
  ['/cv-africa', '/cv-africa.html'],
  ['/agents-ia', '/agents-ia.html'],
  ['/assistant', '/assistant.html'],
  ['/communaute', '/communaute.html'],
  ['/faq', '/faq.html'],
  ['/contact', '/contact.html'],
  ['/cgv', '/cgv.html'],
  ['/confidentialite', '/confidentialite-static.html'],
  ['/privacy', '/confidentialite-static.html'],
  ['/remboursement', '/remboursement.html'],
  ['/mentions-legales', '/mentions-legales.html'],
  // Cockpit administrateur (page statique privée, noindex).
  ['/admin/login', '/admin-login.html'],
  ['/admin/login/', '/admin-login.html'],
  ['/admin/mfa', '/admin-mfa.html'],
  ['/admin/mfa/', '/admin-mfa.html'],
  ['/admin', '/admin-dashboard.html'],
  ['/admin/', '/admin-dashboard.html'],
  ['/admin/demandes', '/admin-demandes.html'],
  ['/admin/demandes/', '/admin-demandes.html'],
  ['/admin/devis', '/admin-devis.html'],
  ['/admin/devis/', '/admin-devis.html'],
  ['/admin/tickets', '/admin-tickets.html'],
  ['/admin/tickets/', '/admin-tickets.html'],
  ['/studio-agence/rendez-vous', '/studio-agence/rendez-vous.html'],
  ['/studio-agence/rendez-vous/', '/studio-agence/rendez-vous.html'],
]);

const REDIRECTS = new Map([
  ['/studio-agence/espace', '/app'],
  ['/studio-agence/espace/', '/app'],
  ['/studio-live', '/studio-agence'],
  ['/studio-live.html', '/studio-agence'],
  ['/studio-agence.html', '/studio-agence'],
  ['/studio/regie.html', '/studio-agence'],
  ['/data-deletion-instructions', '/meta/data-deletion-instructions'],
  ['/studio-agence/meta', '/studio-agence/meta.html'],
  ['/studio-live/', '/studio-agence'],
  ['/studio/regie', '/studio-agence'],
  ['/studio/regie/', '/studio-agence'],
]);

const NOINDEX_PATHS = new Set([
  '/ebook-maroc/merci',
  '/ebook-africa/merci',
  '/ebook-africa/cv/merci',
  '/mon-espace',
  '/admin-videos',
  '/admin',
  '/admin/',
  '/admin/demandes',
  '/admin/demandes/',
  '/admin/devis',
  '/admin/devis/',
  '/admin/tickets',
  '/admin/tickets/',
  '/admin/login',
  '/admin/login/',
  '/admin/mfa',
  '/admin/mfa/',
  '/admin-login.html',
  '/admin-mfa.html',
  '/admin-demandes.html',
  '/admin-devis.html',
  '/admin-tickets.html',
  '/admin-dashboard.html',
  '/devis-paiement.html',
  '/app',
  '/app/',
  '/app/index.html',
  '/studio-agence/espace',
  '/studio-agence/espace/',
]);

// --- Politique de cache -----------------------------------------------------
// HTML (et /) : no-cache (revalidation systématique).
// Service worker Flutter : no-cache, no-store (mises à jour immédiates).
// main.dart.js / flutter_bootstrap.js : 10 min puis revalidation.
// Assets Flutter (canvaskit/, assets/, icons/, images/, videos/ — dont images
// et polices du build) : 24 h immuables. Tout le reste hors Flutter (JS/CSS,
// images/polices Studio Agence, favicon, JSON, vidéos…) : 1 h.
const FLUTTER_ASSET_PREFIXES = ['/canvaskit/', '/assets/', '/icons/', '/images/', '/videos/'];
const EXT_IMAGES_FONTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico',
  '.otf', '.ttf', '.woff', '.woff2',
]);
const EXT_JS_CSS = new Set(['.js', '.mjs', '.css']);

function estAssetFlutter(reqPath) {
  return FLUTTER_ASSET_PREFIXES.some((prefixe) => reqPath.startsWith(prefixe));
}

function cacheControl(reqPath, finalFile, ext) {
  if (ext === '.html') return 'no-cache';
  if (finalFile.endsWith('/flutter_service_worker.js')) {
    return 'no-cache, no-store, must-revalidate';
  }
  if (reqPath === '/main.dart.js' || reqPath === '/flutter_bootstrap.js') {
    return 'public, max-age=600, must-revalidate';
  }
  if (estAssetFlutter(reqPath)) return 'public, max-age=86400, immutable';
  // Hors Flutter (JS/CSS/images/polices non-Flutter) : 1 h.
  if (EXT_IMAGES_FONTS.has(ext)) return 'public, max-age=3600';
  if (EXT_JS_CSS.has(ext)) return 'public, max-age=3600';
  return 'public, max-age=3600';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.frag': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.symbols': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
};

function urlPath(u) {
  let p = (u || '/').split('?')[0].split('#')[0];
  if (p === '') p = '/';
  try {
    p = decodeURIComponent(p);
  } catch (e) {
    // garder tel quel si mal encodé
  }
  return p;
}

function resolveFile(p) {
  if (REWRITES.has(p)) {
    return path.posix.join(ROOT, REWRITES.get(p));
  }
  let q = p;
  if (q.length > 1 && q.endsWith('/')) q = q.slice(0, -1);
  if (q === '/') q = '/index.html';
  let file = path.posix.normalize(path.posix.join(ROOT, q));
  if (file !== ROOT && !file.startsWith(ROOT + '/')) {
    return null;
  }
  return file;
}

function buildHeaders(reqPath, resolvedFile, data) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': PERMISSIONS_POLICY,
    'Content-Security-Policy': CSP,
  };
  if (reqPath.startsWith('/live/')) {
    h['Referrer-Policy'] = 'no-referrer';
  }
  const ext = path.posix.extname(resolvedFile).toLowerCase();
  h['Cache-Control'] = cacheControl(reqPath, resolvedFile, ext);
  // Précharge du bundle Flutter sur les coquilles HTML qui chargent
  // flutter_bootstrap.js (accueil, /boutique, /guide, …). Les pages hors
  // Flutter (Studio Agence, meta, cockpit admin, pages statiques) sont exclues.
  if (
    ext === '.html' && data && data.includes('flutter_bootstrap.js') &&
    !reqPath.startsWith('/studio-agence/') &&
    !reqPath.startsWith('/meta') &&
    !reqPath.startsWith('/admin')
  ) {
    h['Link'] = '</main.dart.js>; rel=preload; as=script; crossorigin';
  }
  if (NOINDEX_PATHS.has(reqPath)) {
    h['X-Robots-Tag'] = 'noindex, nofollow';
  }
  return h;
}

// ============================================================================
//  Phase 3 — authentification admin : cookies HttpOnly + MFA TOTP + proxy Edge.
//  - Aucun token Supabase n'est stocké dans le navigateur (cookies HttpOnly).
//  - /admin* est protégé côté serveur (redirection /admin/login ou /admin/mfa).
//  - /api/admin/<fn> vérifie le cookie MFA puis relaie vers l'Edge avec Bearer.
//  - /api/admin/login, /api/admin/magic, /api/admin/session posent les cookies.
// ============================================================================
const ADMIN_COOKIES = {
  at: '__Host-el_at',
  rt: '__Host-el_rt',
  mfa: '__Host-el_mfa',
};
const ADMIN_PROTECTED = new Set([
  '/admin', '/admin/', '/admin/demandes', '/admin/demandes/', '/admin/devis', '/admin/devis/',
  '/admin/tickets', '/admin/tickets/', '/admin-dashboard.html', '/admin-demandes.html',
  '/admin-devis.html', '/admin-tickets.html', '/admin/index.html',
]);
const ADMIN_PROXY_ALLOWLIST = new Set(['admin-stats', 'admin-demandes', 'admin-tickets', 'devis-admin']);
const ADMIN_MFA_MAX_AGE = 8 * 3600;
const ADMIN_AT_MAX_AGE = 3600;
const ADMIN_RT_MAX_AGE = 7 * 24 * 3600;
const ADMIN_IP_LIMITES = new Map();

function supaOrigin() {
  return String(process.env.SUPABASE_URL || '').replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}
function siteOrigin() {
  return String(process.env.SITE_URL || 'https://e-booklive.offboard-hub.com').replace(/\/+$/, '');
}
function adminCookieHeader(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
function ajouterCookie(res, name, value, maxAge) {
  const existant = res.getHeader('Set-Cookie');
  const liste = existant ? (Array.isArray(existant) ? existant.slice() : [String(existant)]) : [];
  liste.push(adminCookieHeader(name, value, maxAge));
  res.setHeader('Set-Cookie', liste);
}
function effacerCookiesAdmin(res) {
  for (const nom of Object.values(ADMIN_COOKIES)) ajouterCookie(res, nom, '', 0);
}
function lireCookies(req) {
  const out = {};
  const brut = String(req.headers.cookie || '');
  for (const morceau of brut.split(';')) {
    const i = morceau.indexOf('=');
    if (i < 0) continue;
    out[morceau.slice(0, i).trim()] = decodeURIComponent(morceau.slice(i + 1).trim());
  }
  return out;
}
function envoyerJson(res, status, obj) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}
function rediriger(res, cible) {
  res.writeHead(302, { Location: cible, 'Cache-Control': 'no-store' });
  res.end();
}
function ipRequete(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'inconnue').split(',')[0].trim().slice(0, 80);
}
function limiteDepassee(ip, action, max, fenetreMs) {
  const cle = `${action}:${ip}`;
  const maintenant = Date.now();
  let entree = ADMIN_IP_LIMITES.get(cle);
  if (!entree || maintenant - entree.debut > fenetreMs) {
    entree = { debut: maintenant, n: 0 };
    ADMIN_IP_LIMITES.set(cle, entree);
  }
  entree.n += 1;
  if (ADMIN_IP_LIMITES.size > 5000) {
    for (const [k, v] of ADMIN_IP_LIMITES) if (maintenant - v.debut > 3600000) ADMIN_IP_LIMITES.delete(k);
  }
  return entree.n > max;
}
function reinitialiserLimite(ip, action) {
  ADMIN_IP_LIMITES.delete(`${action}:${ip}`);
}
function verifierOrigine(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin.replace(/\/+$/, '') === siteOrigin();
}
function lireCorpsJson(req, maxOctets = 1048576) {
  return new Promise((resolve, reject) => {
    let taille = 0;
    const morceaux = [];
    req.on('data', (c) => {
      taille += c.length;
      if (taille > maxOctets) {
        reject(Object.assign(new Error('Corps trop volumineux.'), { status: 413 }));
        req.destroy();
        return;
      }
      morceaux.push(c);
    });
    req.on('end', () => {
      try {
        const txt = Buffer.concat(morceaux).toString('utf8').trim();
        resolve(txt ? JSON.parse(txt) : {});
      } catch (_) {
        reject(Object.assign(new Error('JSON invalide.'), { status: 400 }));
      }
    });
    req.on('error', () => reject(Object.assign(new Error('Lecture impossible.'), { status: 400 })));
  });
}
function decoderJwt(jeton) {
  try {
    const parties = String(jeton || '').split('.');
    if (parties.length < 2) return null;
    const b64 = parties[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(pad, 'base64').toString('utf8'));
    return payload && payload.sub ? payload : null;
  } catch (_) {
    return null;
  }
}
async function estAdminSupabase(uid) {
  try {
    const r = await fetch(`${supaOrigin()}/rest/v1/profiles?id=eq.${encodeURIComponent(uid)}&select=is_admin,email`, {
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return false;
    const lignes = await r.json();
    return Array.isArray(lignes) && lignes[0] && lignes[0].is_admin === true;
  } catch (e) {
    console.error('[admin-auth] estAdminSupabase:', e.message);
    return false;
  }
}
async function emailAdminSupabase(email) {
  try {
    const r = await fetch(`${supaOrigin()}/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&is_admin=eq.true&select=email`, {
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return false;
    const lignes = await r.json();
    return Array.isArray(lignes) && lignes.length > 0;
  } catch (_) {
    return false;
  }
}
async function echangerMotDePasse(email, motDePasse) {
  const r = await fetch(`${supaOrigin()}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '' },
    body: JSON.stringify({ email, password: motDePasse }),
    signal: AbortSignal.timeout(12000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    return { ok: false, error: j.error_description || j.msg || 'E-mail ou mot de passe incorrect.' };
  }
  return { ok: true, tokens: { access_token: j.access_token, refresh_token: j.refresh_token || '', expires_in: Number(j.expires_in) || 3600 } };
}
async function rafraichirJetons(refreshToken) {
  if (!refreshToken) return null;
  try {
    const r = await fetch(`${supaOrigin()}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) return null;
    return { access_token: j.access_token, refresh_token: j.refresh_token || refreshToken, expires_in: Number(j.expires_in) || 3600 };
  } catch (_) {
    return null;
  }
}
function poserJetons(res, tokens) {
  ajouterCookie(res, ADMIN_COOKIES.at, tokens.access_token, ADMIN_AT_MAX_AGE);
  if (tokens.refresh_token) ajouterCookie(res, ADMIN_COOKIES.rt, tokens.refresh_token, ADMIN_RT_MAX_AGE);
}
function signatureMfa(uid, exp) {
  return crypto.createHmac('sha256', process.env.ADMIN_MFA_SECRET || '').update(`${uid}.${exp}`).digest('base64url');
}
function creerCookieMfa(uid) {
  const exp = Date.now() + ADMIN_MFA_MAX_AGE * 1000;
  return `${uid}.${exp}.${signatureMfa(uid, exp)}`;
}
function verifierCookieMfa(valeur, uidAttendu) {
  try {
    if (!valeur || !uidAttendu || !process.env.ADMIN_MFA_SECRET) return false;
    const parties = String(valeur).split('.');
    if (parties.length !== 3) return false;
    const [uid, expStr, sig] = parties;
    const exp = Number(expStr);
    if (!uid || uid !== uidAttendu || !Number.isFinite(exp) || exp < Date.now()) return false;
    const attendu = signatureMfa(uid, exp);
    if (attendu.length !== sig.length) return false;
    return crypto.timingSafeEqual(Buffer.from(attendu), Buffer.from(sig));
  } catch (_) {
    return false;
  }
}
// Session depuis les cookies : vérifie l'admin, rafraîchit si nécessaire, repose les cookies.
async function sessionDepuisCookies(req, res) {
  const c = lireCookies(req);
  let at = c[ADMIN_COOKIES.at] || '';
  let rt = c[ADMIN_COOKIES.rt] || '';
  if (!at && !rt) return null;
  let payload = decoderJwt(at);
  let jeton = at;
  if (!payload || !payload.exp || payload.exp * 1000 < Date.now() + 30000) {
    const rafraichi = await rafraichirJetons(rt);
    if (!rafraichi) return null;
    poserJetons(res, rafraichi);
    jeton = rafraichi.access_token;
    payload = decoderJwt(jeton);
    if (!payload) return null;
  }
  if (!(await estAdminSupabase(payload.sub))) return null;
  return { access: jeton, uid: payload.sub, email: payload.email || '', mfa: verifierCookieMfa(c[ADMIN_COOKIES.mfa], payload.sub) };
}
// --- TOTP (RFC 6238, SHA1, 6 chiffres, 30 s, fenêtre ±1) -------------------
function base32Decoder(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const propre = String(secret || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let valeur = 0; const octets = [];
  for (const ch of propre) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    valeur = (valeur << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(octets);
}
function totpCode(secret, compteur) {
  const cle = base32Decoder(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(compteur / 0x100000000), 0);
  buf.writeUInt32BE(compteur >>> 0, 4);
  const h = crypto.createHmac('sha1', cle).update(buf).digest();
  const offset = h[h.length - 1] & 0x0f;
  const code = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(code % 1000000).padStart(6, '0');
}
function verifierTotp(code, secret) {
  if (!/^\d{6}$/.test(String(code || '')) || !secret) return false;
  const compteur = Math.floor(Date.now() / 30000);
  const attendu = String(code);
  for (let delta = -1; delta <= 1; delta++) {
    const candidat = totpCode(secret, compteur + delta);
    if (candidat.length === attendu.length && crypto.timingSafeEqual(Buffer.from(candidat), Buffer.from(attendu))) return true;
  }
  return false;
}
function otpauthUri(email) {
  const secret = process.env.ADMIN_TOTP_SECRET || '';
  return `otpauth://totp/e-booklive%20Admin:${encodeURIComponent(email || 'admin')}?secret=${secret}&issuer=e-booklive&algorithm=SHA1&digits=6&period=30`;
}
// --- Mot de passe admin de secours : code à 6 chiffres dérivé HMAC (fenêtre 10 min) ---
function codeResetAdmin(email) {
  const fenetre = Math.floor(Date.now() / (10 * 60 * 1000));
  const secret = process.env.ADMIN_PASSWORD_CODE_SECRET || process.env.ADMIN_MFA_SECRET || '';
  const h = crypto.createHmac('sha256', secret).update(String(email).toLowerCase() + ':' + fenetre).digest();
  return String(h.readUInt32BE(0) % 1000000).padStart(6, '0');
}
function verifierCodeResetAdmin(email, code) {
  if (!/^\d{6}$/.test(String(code || ''))) return false;
  const attendu = String(code);
  for (const delta of [0, -1]) {
    const fenetre = Math.floor(Date.now() / (10 * 60 * 1000)) + delta;
    const secret = process.env.ADMIN_PASSWORD_CODE_SECRET || process.env.ADMIN_MFA_SECRET || '';
    const h = crypto.createHmac('sha256', secret).update(String(email).toLowerCase() + ':' + fenetre).digest();
    const candidat = String(h.readUInt32BE(0) % 1000000).padStart(6, '0');
    if (candidat.length === attendu.length && crypto.timingSafeEqual(Buffer.from(candidat), Buffer.from(attendu))) return true;
  }
  return false;
}
async function envoyerCodeResetAdmin(email, code) {
  const cle = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.RESEND_FROM_EMAIL || 'Studio Agence <bonjour@e-booklive.offboard-hub.com>').trim();
  if (!cle) return { ok: false, error: 'RESEND_API_KEY manquante' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cle },
      body: JSON.stringify({
        from, to: [email], subject: 'Code de réinitialisation — Admin Studio Agence',
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:13px 17px;border-radius:12px 12px 0 0"><strong>e-booklive · Admin</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e;margin:0 0 6px">Définir votre mot de passe admin</h2><p>Voici votre code de vérification (valable 10 minutes) :</p><p style="font-size:30px;font-weight:900;letter-spacing:8px;color:#0b3b2e;background:#faf8f2;border:1px solid #e8dfcc;border-radius:10px;padding:12px;text-align:center">${code}</p><p>Entrez-le sur <a href="${siteOrigin()}/admin/login">${siteOrigin()}/admin/login</a> avec le nouveau mot de passe que vous avez choisi. La vérification TOTP reste obligatoire pour accéder à l’admin.</p><p style="font-size:11px;color:#7c8794">Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe actuel n’est pas modifié.</p></div></div>`,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return { ok: false, error: 'Resend ' + r.status };
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}
async function definirMotDePasseAdmin(email, motDePasse) {
  try {
    for (let page = 1; page <= 10; page++) {
      const r = await fetch(`${supaOrigin()}/auth/v1/admin/users?page=${page}&per_page=200`, {
        headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) return { ok: false, error: 'Supabase admin users ' + r.status };
      const j = await r.json().catch(() => ({}));
      const users = j.users || [];
      const u = users.find((x) => String(x.email || '').toLowerCase() === String(email).toLowerCase());
      if (u) {
        const up = await fetch(`${supaOrigin()}/auth/v1/admin/users/${u.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
          body: JSON.stringify({ password: motDePasse }),
          signal: AbortSignal.timeout(12000),
        });
        if (!up.ok) return { ok: false, error: 'Mise à jour Supabase ' + up.status };
        return { ok: true };
      }
      if (users.length < 200) break;
    }
    return { ok: false, error: 'Compte introuvable.' };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

async function traiterApiAdmin(req, res, reqPath) {
  try {
    if (reqPath.startsWith('/api/admin/mfa/') || reqPath.startsWith('/api/admin/')) {
      if (!verifierOrigine(req)) return envoyerJson(res, 403, { success: false, error: 'Origine non autorisée.' });
    }
    const parties = reqPath.split('/').filter(Boolean); // ['api','admin',...]
    const action = parties[2] || '';
    const method = (req.method || 'GET').toUpperCase();
    const ip = ipRequete(req);

    if (action === 'login' && method === 'POST') {
      if (limiteDepassee(ip, 'login', 10, 10 * 60 * 1000)) return envoyerJson(res, 429, { success: false, error: 'Trop de tentatives. Réessayez dans 10 minutes.' });
      const corps = await lireCorpsJson(req);
      const email = String(corps.email || '').trim().toLowerCase();
      const motDePasse = String(corps.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || motDePasse.length < 6) return envoyerJson(res, 400, { success: false, error: 'Renseignez un e-mail et un mot de passe valides.' });
      const r = await echangerMotDePasse(email, motDePasse);
      if (!r.ok) return envoyerJson(res, 401, { success: false, error: r.error });
      const payload = decoderJwt(r.tokens.access_token);
      if (!payload || !(await estAdminSupabase(payload.sub))) return envoyerJson(res, 403, { success: false, error: 'Accès réservé à l’administrateur.' });
      reinitialiserLimite(ip, 'login');
      poserJetons(res, r.tokens);
      return envoyerJson(res, 200, { success: true, mfa_required: true, email: payload.email || email });
    }

    if (action === 'magic' && method === 'POST') {
      if (limiteDepassee(ip, 'magic', 10, 10 * 60 * 1000)) return envoyerJson(res, 429, { success: false, error: 'Trop de demandes. Réessayez dans 10 minutes.' });
      const corps = await lireCorpsJson(req);
      const email = String(corps.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return envoyerJson(res, 400, { success: false, error: 'E-mail invalide.' });
      if (!(await emailAdminSupabase(email))) return envoyerJson(res, 403, { success: false, error: 'Accès réservé à l’administrateur.' });
      const r = await fetch(`${supaOrigin()}/auth/v1/otp?redirect_to=${encodeURIComponent(siteOrigin() + '/admin/login')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '' },
        body: JSON.stringify({ email, create_user: false }),
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) return envoyerJson(res, 502, { success: false, error: 'Envoi du lien magique impossible pour le moment.' });
      return envoyerJson(res, 200, { success: true, message: 'Lien magique envoyé. Ouvrez votre boîte e-mail, puis revenez sur cette page.' });
    }

    if (action === 'session' && method === 'POST') {
      const corps = await lireCorpsJson(req);
      const access = String(corps.access_token || '');
      const refresh = String(corps.refresh_token || '');
      const payload = decoderJwt(access);
      if (!payload) return envoyerJson(res, 400, { success: false, error: 'Jeton invalide.' });
      let ok = false;
      try {
        const r = await fetch(`${supaOrigin()}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '', Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10000) });
        ok = r.ok;
      } catch (_) {}
      if (!ok || !(await estAdminSupabase(payload.sub))) return envoyerJson(res, 403, { success: false, error: 'Accès réservé à l’administrateur.' });
      poserJetons(res, { access_token: access, refresh_token: refresh, expires_in: 3600 });
      return envoyerJson(res, 200, { success: true, mfa_required: true, email: payload.email || '' });
    }

    if (action === 'password' && parties[3] === 'code' && method === 'POST') {
      if (limiteDepassee(ip, 'pwdcode', 5, 10 * 60 * 1000)) return envoyerJson(res, 429, { success: false, error: 'Trop de demandes. Réessayez dans 10 minutes.' });
      const corps = await lireCorpsJson(req);
      const email = String(corps.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return envoyerJson(res, 400, { success: false, error: 'E-mail invalide.' });
      if (!(await emailAdminSupabase(email))) return envoyerJson(res, 403, { success: false, error: 'Accès réservé à l’administrateur.' });
      const envoi = await envoyerCodeResetAdmin(email, codeResetAdmin(email));
      if (!envoi.ok) { console.error('[admin-reset] envoi:', envoi.error); return envoyerJson(res, 502, { success: false, error: 'Envoi du code impossible. Réessayez.' }); }
      return envoyerJson(res, 200, { success: true, message: 'Code envoyé par e-mail (valable 10 minutes).' });
    }

    if (action === 'password' && parties[3] === 'reset' && method === 'POST') {
      if (limiteDepassee(ip, 'pwdreset', 8, 10 * 60 * 1000)) return envoyerJson(res, 429, { success: false, error: 'Trop de tentatives. Réessayez dans 10 minutes.' });
      const corps = await lireCorpsJson(req);
      const email = String(corps.email || '').trim().toLowerCase();
      const code = String(corps.code || '').replace(/\s+/g, '');
      const motDePasse = String(corps.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return envoyerJson(res, 400, { success: false, error: 'E-mail invalide.' });
      if (!/^\d{6}$/.test(code)) return envoyerJson(res, 400, { success: false, error: 'Code à 6 chiffres requis.' });
      if (motDePasse.length < 10) return envoyerJson(res, 400, { success: false, error: 'Mot de passe : 10 caractères minimum.' });
      if (!(await emailAdminSupabase(email))) return envoyerJson(res, 403, { success: false, error: 'Accès réservé à l’administrateur.' });
      if (!verifierCodeResetAdmin(email, code)) return envoyerJson(res, 401, { success: false, error: 'Code invalide ou expiré.' });
      const maj = await definirMotDePasseAdmin(email, motDePasse);
      if (!maj.ok) { console.error('[admin-reset] maj:', maj.error); return envoyerJson(res, 500, { success: false, error: 'Mise à jour du mot de passe impossible.' }); }
      reinitialiserLimite(ip, 'pwdreset');
      effacerCookiesAdmin(res);
      return envoyerJson(res, 200, { success: true, message: 'Mot de passe enregistré. Connectez-vous avec ce mot de passe, puis validez votre code TOTP.' });
    }

    if (action === 'logout' && method === 'POST') {
      effacerCookiesAdmin(res);
      return envoyerJson(res, 200, { success: true });
    }

    if (action === 'status' && method === 'GET') {
      const s = await sessionDepuisCookies(req, res);
      if (!s) { effacerCookiesAdmin(res); return envoyerJson(res, 401, { success: false, authenticated: false, error: 'Connexion requise.' }); }
      return envoyerJson(res, 200, { success: true, authenticated: true, mfa_required: !s.mfa, mfa_ok: s.mfa, email: s.email });
    }

    if (action === 'mfa' && parties[3] === 'setup' && method === 'GET') {
      const s = await sessionDepuisCookies(req, res);
      if (!s) return envoyerJson(res, 401, { success: false, error: 'Connexion requise.' });
      if (!process.env.ADMIN_TOTP_SECRET) return envoyerJson(res, 503, { success: false, error: 'MFA non configurée.' });
      return envoyerJson(res, 200, { success: true, email: s.email, secret: process.env.ADMIN_TOTP_SECRET, otpauth: otpauthUri(s.email), mfa_ok: s.mfa });
    }

    if (action === 'mfa' && parties[3] === 'qr' && method === 'GET') {
      const s = await sessionDepuisCookies(req, res);
      if (!s) return envoyerJson(res, 401, { success: false, error: 'Connexion requise.' });
      try {
        const img = fs.readFileSync('/opt/e-booklive/admin-mfa-qr.png');
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': img.length });
        res.end(img);
      } catch (_) {
        envoyerJson(res, 404, { success: false, error: 'QR indisponible.' });
      }
      return;
    }

    if (action === 'mfa' && parties[3] === 'verify' && method === 'POST') {
      if (limiteDepassee(ip, 'mfa', 8, 10 * 60 * 1000)) return envoyerJson(res, 429, { success: false, error: 'Trop de tentatives. Réessayez dans 10 minutes.' });
      const s = await sessionDepuisCookies(req, res);
      if (!s) return envoyerJson(res, 401, { success: false, error: 'Connexion requise.' });
      const corps = await lireCorpsJson(req);
      const code = String(corps.code || '').replace(/\s+/g, '');
      if (!verifierTotp(code, process.env.ADMIN_TOTP_SECRET || '')) return envoyerJson(res, 401, { success: false, error: 'Code à 6 chiffres invalide ou expiré.' });
      reinitialiserLimite(ip, 'mfa');
      ajouterCookie(res, ADMIN_COOKIES.mfa, creerCookieMfa(s.uid), ADMIN_MFA_MAX_AGE);
      return envoyerJson(res, 200, { success: true });
    }

    if (method !== 'POST' && method !== 'GET') return envoyerJson(res, 405, { success: false, error: 'Méthode non autorisée.' });
    if (!ADMIN_PROXY_ALLOWLIST.has(action)) return envoyerJson(res, 404, { success: false, error: 'Action administrateur inconnue.' });
    const s = await sessionDepuisCookies(req, res);
    if (!s) { effacerCookiesAdmin(res); return envoyerJson(res, 401, { success: false, error: 'Session expirée. Reconnectez-vous.' }); }
    if (!s.mfa) return envoyerJson(res, 401, { success: false, mfa: true, error: 'Vérification MFA requise.' });
    const corps = method === 'POST' ? await lireCorpsJson(req) : null;
    const requeteUrl = String(req.url || '');
    const queryString = requeteUrl.includes('?') ? requeteUrl.slice(requeteUrl.indexOf('?')) : '';
    let access = s.access;
    let reponse;
    for (let tentative = 0; tentative < 2; tentative++) {
      reponse = await fetch(`${supaOrigin()}/functions/v1/${action}${queryString}`, {
        method,
        headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '', Authorization: `Bearer ${access}` },
        ...(method === 'POST' ? { body: JSON.stringify(corps) } : {}),
        signal: AbortSignal.timeout(60000),
      });
      if (reponse.status !== 401 || tentative === 1) break;
      const rt = lireCookies(req)[ADMIN_COOKIES.rt] || '';
      const rafraichi = await rafraichirJetons(rt);
      if (!rafraichi) break;
      poserJetons(res, rafraichi);
      access = rafraichi.access_token;
    }
    const texte = await reponse.text();
    if (reponse.status === 401) { effacerCookiesAdmin(res); }
    res.writeHead(reponse.status, { 'Content-Type': reponse.headers.get('content-type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(texte);
    return;
  } catch (e) {
    const status = e && e.status ? e.status : 500;
    console.error('[api-admin]', e && e.message ? e.message : e);
    envoyerJson(res, status, { success: false, error: status === 500 ? 'Erreur serveur administrateur.' : String(e.message || 'Requête invalide.') });
  }
}

function serve(req, res) {
  const reqPath = urlPath(req.url);
  if (reqPath.startsWith('/api/admin/')) {
    traiterApiAdmin(req, res, reqPath);
    return;
  }
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  // Ancien Studio Live : toutes les salles /live/* sont fermées et redirigées.
  if (reqPath === '/live' || reqPath.startsWith('/live/')) {
    res.writeHead(301, { Location: '/studio-agence', 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  // OAuth Google : le redirect URI enregistré est la page d'accueil ; on relaie vers le callback.
  // Le préfixe de state "ga." identifie la connexion /app (Google login) ; sinon intégrations (relay).
  if (reqPath === '/' && /[?&]code=/.test(req.url || '') && /[?&]state=/.test(req.url || '')) {
    const qs = String(req.url).slice(String(req.url).indexOf('?'));
    let etat = '';
    try { etat = new URLSearchParams(qs).get('state') || ''; } catch (_) {}
    const cible = etat.startsWith('ga.') ? '/app/google-callback.html' : '/google/callback';
    res.writeHead(302, { Location: cible + qs, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (REDIRECTS.has(reqPath)) {
    res.writeHead(301, { Location: REDIRECTS.get(reqPath), 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  // Phase 3 : pages admin protégées côté serveur (cookies HttpOnly + MFA).
  if (ADMIN_PROTECTED.has(reqPath)) {
    const c = lireCookies(req);
    const at = c[ADMIN_COOKIES.at] || '';
    const payload = decoderJwt(at);
    if (!at || !payload) { rediriger(res, '/admin/login'); return; }
    if (!verifierCookieMfa(c[ADMIN_COOKIES.mfa], payload.sub)) { rediriger(res, '/admin/mfa'); return; }
  }
  let file = resolveFile(reqPath);
  if (file === null) {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  fs.stat(file, (err, st) => {
    let finalFile = file;
    if (err || !st.isFile()) {
      finalFile = path.posix.join(ROOT, 'index.html'); // repli SPA
    }
    fs.readFile(finalFile, (err2, data) => {
      if (err2) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.posix.extname(finalFile).toLowerCase();
      const headers = buildHeaders(reqPath, finalFile, data);
      headers['Content-Type'] = MIME[ext] || 'application/octet-stream';
      headers['Content-Length'] = data.length;
      res.writeHead(200, headers);
      res.end(method === 'HEAD' ? undefined : data);
    });
  });
}

const server = http.createServer(serve);
server.listen(PORT, HOST, () => {
  console.log('e-booklive serveur demarre sur ' + HOST + ':' + PORT + ' (racine ' + ROOT + ')');
});

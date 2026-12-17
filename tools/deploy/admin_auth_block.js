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

    if (method !== 'POST') return envoyerJson(res, 405, { success: false, error: 'Méthode non autorisée.' });
    if (!ADMIN_PROXY_ALLOWLIST.has(action)) return envoyerJson(res, 404, { success: false, error: 'Action administrateur inconnue.' });
    const s = await sessionDepuisCookies(req, res);
    if (!s) { effacerCookiesAdmin(res); return envoyerJson(res, 401, { success: false, error: 'Session expirée. Reconnectez-vous.' }); }
    if (!s.mfa) return envoyerJson(res, 401, { success: false, mfa: true, error: 'Vérification MFA requise.' });
    const corps = await lireCorpsJson(req);
    let access = s.access;
    let reponse;
    for (let tentative = 0; tentative < 2; tentative++) {
      reponse = await fetch(`${supaOrigin()}/functions/v1/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '', Authorization: `Bearer ${access}` },
        body: JSON.stringify(corps),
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
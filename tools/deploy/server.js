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

const ROOT = '/var/www/e-booklive';
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '127.0.0.1';

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.paddle.com https://meet.jit.si https://meet.e-booklive.offboard-hub.com https://www.gstatic.com https://youcanpay.com https://*.youcanpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.paddle.com https://sandbox-api.paddle.com https://meet.jit.si wss://meet.jit.si https://meet.e-booklive.offboard-hub.com wss://meet.e-booklive.offboard-hub.com https://www.gstatic.com https://fonts.gstatic.com https://youcanpay.com https://*.youcanpay.com https://n8n.e-booklive.offboard-hub.com; frame-src 'self' https://live.e-booklive.offboard-hub.com https://meet.jit.si https://meet.e-booklive.offboard-hub.com https://*.paddle.com https://youcanpay.com https://*.youcanpay.com; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' https://*.supabase.co https://youcanpay.com https://*.youcanpay.com; frame-ancestors 'self'";

const PERMISSIONS_POLICY = 'camera=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), microphone=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), display-capture=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com"), fullscreen=(self "https://meet.jit.si" "https://meet.e-booklive.offboard-hub.com")';

const REWRITES = new Map([
  ['/boutique', '/boutique.html'],
  ['/studio-agence', '/studio-agence/index.html'],
  ['/studio-agence/', '/studio-agence/index.html'],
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
]);

const REDIRECTS = new Map([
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
]);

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

function buildHeaders(reqPath, resolvedFile) {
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
  if (resolvedFile.endsWith('/flutter_service_worker.js') || resolvedFile.endsWith('/index.html')) {
    h['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }
  if (NOINDEX_PATHS.has(reqPath)) {
    h['X-Robots-Tag'] = 'noindex, nofollow';
  }
  return h;
}

function serve(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  const reqPath = urlPath(req.url);
  if (REDIRECTS.has(reqPath)) {
    res.writeHead(301, { Location: REDIRECTS.get(reqPath), 'Cache-Control': 'no-cache' });
    res.end();
    return;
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
      const headers = buildHeaders(reqPath, finalFile);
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

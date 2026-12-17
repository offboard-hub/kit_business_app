/* Phase 3 — shim admin : les tokens sont dans des cookies HttpOnly, jamais en JS.
   - Réécrit les appels Edge admin vers /api/admin/<fn> (même origine, cookies + MFA).
   - Les pages historiques croient avoir une session : on leur donne une session factice.
   - Redirige vers /admin/login (session) ou /admin/mfa (MFA) si nécessaire. */
(function () {
  'use strict';
  var KEY = 'ebooklive.admin.session.v1';
  try {
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, JSON.stringify({ access_token: 'cookie', refresh_token: '', expires_at: Date.now() + 86400000, email: '' }));
    }
  } catch (_) {}
  var EDGE = /\/functions\/v1\/(admin-stats|admin-demandes|admin-tickets|devis-admin)(\?.*)?$/;
  var origineFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var m = url.match(EDGE);
      if (m) {
        init = Object.assign({}, init || {});
        init.credentials = 'same-origin';
        var hs = new Headers(init.headers || {});
        hs.delete('authorization');
        hs.delete('apikey');
        init.headers = hs;
        var qs = url.indexOf('?') >= 0 ? url.slice(url.indexOf('?')) : '';
        return origineFetch('/api/admin/' + m[1] + qs, init).then(function (r) {
          if (r.status === 401 || r.status === 403) {
            return r.clone().json().catch(function () { return {}; }).then(function (j) {
              if (j && j.mfa) { location.href = '/admin/mfa'; }
              else if (r.status === 401) { location.href = '/admin/login'; }
              return r;
            });
          }
          return r;
        });
      }
      if (/\/auth\/v1\/token\?grant_type=refresh_token/.test(url)) {
        return Promise.resolve(new Response(JSON.stringify({ access_token: 'cookie', refresh_token: '', expires_in: 3600, user: { email: '' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
    } catch (_) {}
    return origineFetch(input, init);
  };
  function afficherApp() {
    try {
      var st = document.createElement('style');
      st.textContent = '#vue-login,#vue-connexion{display:none!important}';
      document.head.appendChild(st);
      var app = document.getElementById('vue-app') || document.getElementById('vue-tableau');
      if (app) { app.classList.remove('hidden'); app.removeAttribute('hidden'); }
    } catch (_) {}
  }
  document.addEventListener('DOMContentLoaded', function () {
    afficherApp();
    origineFetch('/api/admin/status', { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { location.href = '/admin/login'; return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j) return;
      if (j.mfa_required) { location.href = '/admin/mfa'; return; }
      if (j.email) {
        var w = document.getElementById('who');
        if (w) w.textContent = j.email;
      }
    }).catch(function () {});
    document.addEventListener('click', function (ev) {
      var cible = ev.target && ev.target.closest ? ev.target.closest('#btn-logout,#btn-deconnexion') : null;
      if (!cible) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      origineFetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(function () { }).then(function () { location.href = '/admin/login'; });
    }, true);
  });
})();

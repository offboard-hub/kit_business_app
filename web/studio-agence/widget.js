/* Studio Agence — widget de chat public (Phase 1 : Chatbot site).
 * Intégration : <script src="https://e-booklive.offboard-hub.com/studio-agence/widget.js" data-key="CLE_TENANT" defer></script>
 * Aucune dépendance, style isolé en Shadow DOM, clé publique widget uniquement.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  var KEY = script && script.getAttribute('data-key');
  if (!KEY) return;
  if (window.__SA_WIDGET__) return;
  window.__SA_WIDGET__ = true;

  var EDGE = 'https://ynephuutnazdnjhsdlsy.supabase.co/functions/v1/agence-chat';
  var SESSION = '';
  try { SESSION = localStorage.getItem('sa_widget_' + KEY) || ''; } catch (e) {}
  if (!SESSION) {
    SESSION = 'w-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try { localStorage.setItem('sa_widget_' + KEY, SESSION); } catch (e) {}
  }

  var host = document.createElement('div');
  host.setAttribute('data-studio-agence-widget', '');
  host.style.cssText = 'position:fixed;z-index:2147483000;right:18px;bottom:18px;font-family:"Segoe UI",Arial,sans-serif;';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  document.body.appendChild(host);

  root.innerHTML = '<style>' +
    ':host{all:initial}*{box-sizing:border-box;font-family:"Segoe UI",Arial,sans-serif}' +
    '.wrap{position:relative}' +
    '.launcher{width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;background:linear-gradient(140deg,#0f5c44,#0b3b2e);color:#f6e7b8;font-size:25px;box-shadow:0 14px 34px rgba(11,59,46,.42);display:flex;align-items:center;justify-content:center;position:relative;transition:transform .2s}' +
    '.launcher:hover{transform:translateY(-2px) scale(1.03)}' +
    '.launcher .dot{position:absolute;top:3px;right:3px;width:11px;height:11px;border-radius:50%;background:#5ee0ac;border:2px solid #0b3b2e}' +
    '.panel{position:absolute;right:0;bottom:72px;width:min(372px,calc(100vw - 28px));height:min(540px,calc(100vh - 110px));background:#fff;border:1px solid #e8dfcc;border-radius:20px;box-shadow:0 28px 70px rgba(11,26,43,.28);overflow:hidden;display:none;flex-direction:column}' +
    '.panel.open{display:flex}' +
    '.head{background:linear-gradient(140deg,#0b3b2e,#0d4637);color:#f7f1e5;padding:14px 15px;display:flex;align-items:center;gap:10px}' +
    '.avatar{width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#f6e7b8,#d4a63a);color:#1a1408;display:grid;place-items:center;font-family:Georgia,serif;font-weight:700;font-size:18px;flex:0 0 auto}' +
    '.head strong{display:block;font-size:13px;letter-spacing:.1px}.head small{display:block;font-size:9.5px;color:#b9c9c1;margin-top:2px}' +
    '.head .close{margin-left:auto;background:rgba(255,255,255,.08);border:0;color:#f7f1e5;width:28px;height:28px;border-radius:8px;font-size:16px;cursor:pointer}' +
    '.body{flex:1;overflow-y:auto;padding:14px;background:#fbf8f0;display:flex;flex-direction:column;gap:9px}' +
    '.msg{max-width:86%;padding:9px 11px;border-radius:13px;font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-word}' +
    '.msg.bot{background:#fff;border:1px solid #e8dfcc;color:#0e1a2b;align-self:flex-start;border-top-left-radius:4px}' +
    '.msg.user{background:#0f5c44;color:#fff;align-self:flex-end;border-top-right-radius:4px}' +
    '.msg a{color:#0f5c44;font-weight:700}.msg.user a{color:#f6e7b8}' +
    '.typing{align-self:flex-start;background:#fff;border:1px solid #e8dfcc;border-radius:13px;padding:10px 12px;display:flex;gap:4px}' +
    '.typing i{width:5px;height:5px;border-radius:50%;background:#8a94a2;animation:bl 1s infinite}.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}' +
    '@keyframes bl{0%,80%,100%{opacity:.25}40%{opacity:1}}' +
    '.suggest{display:flex;flex-wrap:wrap;gap:5px;padding:0 12px 8px;background:#fbf8f0}' +
    '.suggest button{border:1px solid #e8dfcc;background:#fff;color:#435062;border-radius:999px;padding:6px 9px;font-size:10px;cursor:pointer}' +
    '.suggest button:hover{border-color:#0f5c44;color:#0f5c44}' +
    '.form{display:flex;gap:7px;padding:10px 11px;border-top:1px solid #e8dfcc;background:#fff}' +
    '.form input{flex:1;min-width:0;border:1px solid #e8dfcc;border-radius:10px;padding:10px 11px;font-size:12px;outline:none;color:#0e1a2b}' +
    '.form input:focus{border-color:#0f5c44;box-shadow:0 0 0 3px rgba(15,92,68,.08)}' +
    '.form button{width:38px;border:0;border-radius:10px;background:linear-gradient(135deg,#0f5c44,#1a7a5d);color:#fff;font-size:15px;cursor:pointer}' +
    '.form button:disabled{opacity:.5}' +
    '.foot{padding:0 12px 9px;font-size:8.5px;color:#8a94a2;background:#fff;text-align:center}' +
    '@media(max-width:480px){.panel{position:fixed;right:14px;left:14px;bottom:82px;width:auto;height:min(70vh,520px)}}' +
    '@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}' +
    '</style>' +
    '<div class="wrap">' +
    '<div class="panel" role="dialog" aria-label="Assistant Studio Agence">' +
      '<div class="head"><div class="avatar">A</div><div><strong>Awa · Studio Agence</strong><small>Assistant IA — répond en français et darija</small></div><button class="close" type="button" aria-label="Fermer">×</button></div>' +
      '<div class="body" role="log" aria-live="polite"></div>' +
      '<div class="suggest"><button type="button" data-q="Quels sont vos agents IA ?">Nos agents</button><button type="button" data-q="Quels sont vos tarifs ?">Tarifs</button><button type="button" data-q="Je veux un chatbot sur mon site">Chatbot site</button></div>' +
      '<form class="form"><input type="text" placeholder="Écrivez votre question…" maxlength="800" aria-label="Votre message"><button type="submit" aria-label="Envoyer">➤</button></form>' +
      '<div class="foot">Propulsé par Studio Agence · ne saisissez jamais de données bancaires ou de mot de passe.</div>' +
    '</div>' +
    '<button class="launcher" type="button" aria-label="Ouvrir le chat Studio Agence">💬<span class="dot"></span></button>' +
    '</div>';

  var panel = root.querySelector('.panel');
  var body = root.querySelector('.body');
  var form = root.querySelector('.form');
  var input = root.querySelector('.form input');
  var sendBtn = root.querySelector('.form button');
  var launcher = root.querySelector('.launcher');
  var closeBtn = root.querySelector('.close');
  var started = false;
  var busy = false;

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function rich(t) {
    var s = esc(t);
    s = s.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  function add(role, text) {
    var d = document.createElement('div');
    d.className = 'msg ' + (role === 'user' ? 'user' : 'bot');
    d.innerHTML = rich(text);
    body.appendChild(d);
    body.scrollTop = body.scrollHeight;
  }
  function openPanel() {
    panel.classList.add('open');
    if (!started) {
      started = true;
      add('bot', "Bonjour 👋 Je suis Awa, l'assistante de Studio Agence. Je peux vous présenter nos agents IA (chatbot site, cerveau d'entreprise, prospection B2B) et nos packs. Que souhaitez-vous automatiser ?");
    }
    setTimeout(function () { input.focus(); }, 60);
  }
  launcher.addEventListener('click', function () { panel.classList.contains('open') ? panel.classList.remove('open') : openPanel(); });
  closeBtn.addEventListener('click', function () { panel.classList.remove('open'); });

  function ask(q) {
    q = String(q || '').trim();
    if (!q || busy) return;
    busy = true; sendBtn.disabled = true; input.value = '';
    add('user', q);
    var typing = document.createElement('div');
    typing.className = 'typing';
    typing.innerHTML = '<i></i><i></i><i></i>';
    body.appendChild(typing); body.scrollTop = body.scrollHeight;
    fetch(EDGE, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_key: KEY, agent_key: 'chatbot_site', message: q, session_id: SESSION, canal: 'web', contact_nom: 'Visiteur site' }),
    }).then(function (r) { return r.json(); }).then(function (j) {
      typing.remove();
      add('bot', (j && j.reply) || "Je n'arrive pas à répondre pour le moment. Écrivez-nous sur WhatsApp : https://wa.me/212691601509");
    }).catch(function () {
      typing.remove();
      add('bot', "Connexion momentanément indisponible. Réessayez ou écrivez-nous sur WhatsApp : https://wa.me/212691601509");
    }).then(function () {
      busy = false; sendBtn.disabled = false; input.focus();
    });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  root.querySelectorAll('.suggest button').forEach(function (b) {
    b.addEventListener('click', function () { ask(b.getAttribute('data-q')); });
  });
})();

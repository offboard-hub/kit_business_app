/* Studio Agence — front léger (vanilla JS, aucune dépendance). */
(function () {
  'use strict';

  const SUPA_URL = 'https://ynephuutnazdnjhsdlsy.supabase.co';
  const SUPA_KEY = 'sb_publishable_abG7DSxcPMPolOnLKPNcJw_Rod7G7S8';
  const EDGE = SUPA_URL + '/functions/v1';
  const N8N_WEBHOOK = '/n8n/webhook/agence-chat';
  const WHATSAPP = 'https://wa.me/212691601509';

  const FALLBACK_AGENTS = [
    { agent_key: 'chatbot_site', icone: '💬', nom: 'Chatbot Site Web', canal: 'Site web', promesse: 'Vendez et répondez à vos visiteurs 24h/24.', description: "Un widget discret collé sur Shopify, YouCan, WordPress ou votre site : il accueille, recommande, répond sur la livraison et capture les commandes.", livrables: ['Widget <script> clé en main', 'Base produits & FAQ', 'Capture commandes et leads', 'Transfert WhatsApp'] },
    { agent_key: 'instagram_dm', icone: '📸', nom: 'Instagram DM & Commentaires', canal: 'Instagram', promesse: 'Répondez à chaque commentaire, vendez en DM.', description: "Connecté à votre compte Instagram Pro : réponses instantanées aux commentaires, qualification des prospects en MP et conclusion de la vente.", livrables: ['Connexion Instagram Pro', 'Commentaires & DM', 'Qualification des prospects', 'Relances automatiques'] },
    { agent_key: 'whatsapp', icone: '🟢', nom: 'WhatsApp Commercial', canal: 'WhatsApp', promesse: 'Darija, français, arabe : votre équipe 24h/24.', description: "Connecté à votre numéro WhatsApp Business : catalogue, questions, confirmation des commandes COD et prise de rendez-vous.", livrables: ['Catalogue et fiches produits', 'Darija / FR / AR / EN', 'Commandes COD et RDV', 'Escalade humaine'] },
    { agent_key: 'prospection_b2b', icone: '🎯', nom: 'Prospection B2B', canal: 'E-mail & Google Places', promesse: 'Trouvez, contactez et qualifiez pendant que vous dormez.', description: "Trouve des prospects locaux via Google Places, envoie des e-mails personnalisés via Resend/Gmail et gère les réponses jusqu'au rendez-vous.", livrables: ['Extraction de prospects locaux', 'E-mails personnalisés', 'Relances et réponses', 'Rendez-vous dans votre agenda'] },
    { agent_key: 'cerveau_entreprise', icone: '🧠', nom: "Cerveau d'Entreprise", canal: 'Telegram / Web privé', promesse: 'Vos procédures, tarifs et PDF répondent pour vous.', description: "Un assistant privé connecté à votre base de connaissances : il forme les nouveaux recrutés et répond aux questions des équipes.", livrables: ['Base RAG (PDF, tarifs, procédures)', 'Bot Telegram privé ou web', 'Réponses sourcées', 'Onboarding des employés'] }
  ];

  const FALLBACK_PLANS = [
    { code: 'starter', nom: 'Starter', prix_mad: 390, prix_fcfa: 25000, prix_eur: 39, prix_usd: 39, nb_agents: 1, messages_inclus: 1500, emails_inclus: 0, populaire: false, features: ['1 agent IA au choix : Chatbot site web ou Cerveau d’entreprise (RAG)', '1 500 messages / mois', 'Base de connaissances privée', 'Mise en ligne en 48h ouvrées', 'Support par e-mail'] },
    { code: 'business', nom: 'Business', prix_mad: 890, prix_fcfa: 55000, prix_eur: 89, prix_usd: 89, nb_agents: 3, messages_inclus: 5000, emails_inclus: 1000, populaire: true, features: ['3 agents Phase 1 : Chatbot site web + Cerveau d’entreprise (RAG) + Prospection B2B', '5 000 messages + 1 000 e-mails / mois', 'Base RAG : 100 documents', 'CRM leads et statistiques', 'Relances automatiques', 'Support prioritaire'] },
    { code: 'scale', nom: 'Scale', prix_mad: 1790, prix_fcfa: 115000, prix_eur: 179, prix_usd: 179, nb_agents: 3, messages_inclus: 20000, emails_inclus: 5000, populaire: false, features: ['3 agents Phase 1 multi-sites / multi-équipes', '20 000 messages + 5 000 e-mails / mois', 'Base RAG étendue', 'Multi-clients / multi-équipes', 'Accompagnement mensuel', 'Support dédié'] }
  ];
  const CURRENCY_PAYS = { MAD: 'MA', FCFA: 'SN', EUR: 'FR', USD: 'US' };
  const PAYS_CURRENCY = { MA: 'MAD', SN: 'FCFA', CI: 'FCFA', CM: 'FCFA', FR: 'EUR', AE: 'USD', US: 'USD' };
  let PLANS = [];
  let currentBilling = 'mensuel';
  let currentCurrency = 'MAD';

  const EXAMPLES = {
    chatbot_site: { client: 'Vous livrez à Casablanca ? Et la robe est dispo en M ?', agent: 'Oui, livraison à Casablanca en 24-48h, paiement à la livraison. La robe wax est disponible en M. Je vous réserve la dernière ?' },
    instagram_dm: { client: 'Commentaire : « Prix ? » sous un Reel', agent: 'Bonjour ! La robe wax est à 9 000 FCFA, livraison offerte cette semaine. Je vous envoie les photos en DM — vous faites quelle taille ?' },
    whatsapp: { client: 'Salam, bghit ncommandi 2 savons et une huile. Wach kayn livraison l’après-midi ?', agent: 'Salam ! Oui : 2 savons + 1 huile = 17 500 FCFA, livraison à moto gratuite aujourd’hui. Je récapitule votre adresse et je confirme la commande COD.' },
    prospection_b2b: { client: 'Trouve des salons de coiffure à Rabat et propose un partenariat.', agent: 'Liste de 32 salons qualifiés trouvée. 12 e-mails personnalisés prêts, relance J+3 programmée. Vous validez avant envoi ; les réponses positives arrivent dans votre agenda.' },
    cerveau_entreprise: { client: 'Quel est le tarif du pack VIP et le délai de livraison ?', agent: 'D’après le document « Tarifs 2026 » page 3 : pack VIP 2 500 DH, livraison 48h. Source citée pour vérification. Je peux vous envoyer la fiche complète.' }
  };

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function renderRich(texte) {
    let s = esc(texte || '');
    s = s.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\n/g, '<br>');
    return s;
  }

  /* ---------- nav ---------- */
  const nav = $('#nav');
  const burger = $('#nav-burger');
  const links = $('#nav-links');
  if (burger && links) {
    burger.addEventListener('click', () => {
      const open = links.classList.toggle('open');
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    links.addEventListener('click', (e) => {
      if (e.target.tagName === 'A') {
        links.classList.remove('open');
        burger.setAttribute('aria-expanded', 'false');
      }
    });
  }
  const onScroll = () => { if (nav) nav.classList.toggle('scrolled', window.scrollY > 12); };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- reveal ---------- */
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('visible'));
  }

  /* ---------- agents ---------- */
  function renderAgents(agents) {
    const grid = $('#agents-grid');
    if (!grid) return;
    // Les agents Meta (Instagram / WhatsApp) sont sur liste d'attente VIP : on n'affiche que les 3 agents Phase 1.
    const visibles = (agents || []).filter((a) => a.agent_key !== 'instagram_dm' && a.agent_key !== 'whatsapp');
    agents = visibles.length ? visibles : (agents || []);
    grid.innerHTML = agents.map((a, i) => {
      const ex = EXAMPLES[a.agent_key] || { client: 'Une question client…', agent: 'L’agent répond avec vos informations et passe la main si besoin.' };
      const soon = a.is_active === false;
      const wide = (i === 0 && !soon) ? ' wide' : '';
      return `<article class="agent-card reveal${wide}${soon ? ' soon' : ''}">
        <div class="agent-top"><div class="agent-ico">${esc(a.icone || '🤖')}</div><div><span class="agent-tag">${esc(a.canal || 'Agent IA')}</span></div>${soon ? '<span class="agent-soon-badge">Bientôt disponible</span>' : ''}</div>
        <h3>${esc(a.nom)}</h3>
        <p class="agent-promise">${esc(a.promesse)}</p>
        <p class="agent-desc">${esc(a.description)}</p>
        <ul class="agent-list">${(a.livrables || []).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        ${soon ? `<div class="agent-soon-note">Activation sous 7 jours — validation Meta en cours. Déjà inclus dans votre pack, sans nouveau paiement.</div>` : `<button type="button" class="agent-toggle" aria-expanded="false" aria-controls="ex-${esc(a.agent_key)}">Voir un échange</button>
        <div class="agent-example" id="ex-${esc(a.agent_key)}">
          <b>Client :</b> ${esc(ex.client)}
          <span class="ex-out"><b>Agent :</b> ${esc(ex.agent)}</span>
        </div>`}
      </article>`;
    }).join('');
    grid.querySelectorAll('.agent-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ex = btn.nextElementSibling;
        const open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (ex) ex.classList.toggle('open', open);
      });
    });
    grid.querySelectorAll('.reveal').forEach((el) => el.classList.add('visible'));
  }

  /* ---------- plans ---------- */
  function fmtPrice(n, cur) {
    const v = Number(n);
    if (cur === 'MAD') return v.toLocaleString('fr-FR') + ' DH';
    if (cur === 'FCFA') return v.toLocaleString('fr-FR') + ' FCFA';
    if (cur === 'EUR') return v.toFixed(2).replace('.', ',') + ' €';
    return v.toFixed(2).replace('.', ',') + ' $';
  }
  function planPrice(p) {
    const key = 'prix_' + currentCurrency.toLowerCase();
    const monthly = Number(p[key] || 0);
    const eq = currentBilling === 'annuel' ? monthly * 0.8 : monthly;
    const total = currentBilling === 'annuel' ? monthly * 12 * 0.8 : monthly;
    return { monthly, eq, total };
  }
  function renderPlans(plans) {
    PLANS = Array.isArray(plans) ? plans : [];
    const grid = $('#plans-grid');
    if (!grid) return;
    grid.innerHTML = PLANS.map((p) => {
      const { eq, total } = planPrice(p);
      const nb = Number(p.nb_agents || 1);
      const msg = Number(p.messages_inclus || 0).toLocaleString('fr-FR');
      const mail = Number(p.emails_inclus || 0);
      const cap = `${nb} agent${nb > 1 ? 's' : ''} · ${msg} messages/mois${mail ? ' · ' + mail.toLocaleString('fr-FR') + ' e-mails/mois' : ''}`;
      return `<article class="plan${p.populaire ? ' pop' : ''}">
        ${p.populaire ? '<span class="plan-badge">Le plus choisi</span>' : ''}
        <span class="plan-name">${esc(p.nom)}</span>
        <div class="plan-price"><strong>${fmtPrice(eq, currentCurrency)}</strong><span>${currentBilling === 'annuel' ? '/ mois · annuel' : '/ mois'}</span></div>
        <div class="plan-usd">${currentBilling === 'annuel' ? `soit <strong>${fmtPrice(total, currentCurrency)}</strong> / an (−20 %)` : 'sans engagement'} · ${esc(cap)}</div>
        <ul class="plan-features">${(p.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <button type="button" class="btn ${p.populaire ? 'primary' : 'ghost'}" data-plan="${esc(p.code)}">Choisir ${esc(p.nom)} <span>→</span></button>
        <div class="plan-cap">${currentBilling === 'annuel' ? 'Annuel −20 %' : 'Mensuel'} · essai 7 jours · sans engagement</div>
      </article>`;
    }).join('');
    grid.querySelectorAll('[data-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-plan');
        const sel = $('#plan-select');
        if (sel) sel.value = code;
        const target = $('#configurer');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const besoin = $('#lead-form [name="besoin"]');
        if (besoin && !besoin.value) besoin.focus({ preventScroll: true });
        toast('Pack ' + (PLANS.find((x) => x.code === code)?.nom || code) + ' sélectionné. Complétez le formulaire.');
      });
    });
  }

  function renderPlansIfLoaded() { if (PLANS.length) renderPlans(PLANS); }
  function syncCurrencyFromCountry(code) {
    const c = PAYS_CURRENCY[String(code || '').toUpperCase()] || 'MAD';
    currentCurrency = c;
    $$('[data-currency]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-currency') === c));
    renderPlansIfLoaded();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-billing]');
    if (b) {
      currentBilling = b.getAttribute('data-billing') === 'annuel' ? 'annuel' : 'mensuel';
      $$('[data-billing]').forEach((x) => x.classList.toggle('active', x === b));
      renderPlansIfLoaded();
      return;
    }
    const c = e.target.closest('[data-currency]');
    if (c) {
      currentCurrency = c.getAttribute('data-currency') || 'MAD';
      $$('[data-currency]').forEach((x) => x.classList.toggle('active', x === c));
      const pays = $('#lead-form [name="pays"]');
      if (pays && CURRENCY_PAYS[currentCurrency]) pays.value = CURRENCY_PAYS[currentCurrency];
      renderPlansIfLoaded();
    }
  });

  async function loadCatalog() {
    try {
      const headers = { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY };
      const [ra, rp] = await Promise.all([
        fetch(SUPA_URL + '/rest/v1/agence_catalog?select=*&actif=eq.true&order=ordre.asc', { headers }),
        fetch(SUPA_URL + '/rest/v1/pricing_plans?select=*&actif=eq.true&order=ordre.asc', { headers })
      ]);
      const agents = ra.ok ? await ra.json() : null;
      let plans = rp.ok ? await rp.json() : null;
      // Tant que pricing_plans n'est pas disponible, on utilise les forfaits Phase 1 de secours.
      if (!Array.isArray(plans) || !plans.length || plans[0].prix_fcfa === undefined) plans = null;
      renderAgents(Array.isArray(agents) && agents.length ? agents : FALLBACK_AGENTS);
      renderPlans(Array.isArray(plans) && plans.length ? plans : FALLBACK_PLANS);
    } catch (e) {
      renderAgents(FALLBACK_AGENTS);
      renderPlans(FALLBACK_PLANS);
    }
  }

  /* ---------- demo chat (n8n -> agence-chat) ---------- */
  const chatBody = $('#chat-body');
  const chatForm = $('#chat-form');
  const chatInput = $('#chat-input');
  const chatSend = $('#chat-send');
  const chatSuggest = $('#chat-suggest');
  let demoSession = '';
  try {
    demoSession = localStorage.getItem('sa_demo_session') || '';
    if (!demoSession) {
      demoSession = 'web-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem('sa_demo_session', demoSession);
    }
  } catch (e) { demoSession = 'web-' + Date.now().toString(36); }
  let chatBusy = false;

  function addChat(role, texte, opts) {
    if (!chatBody) return;
    const div = document.createElement('div');
    div.className = 'bubble ' + (role === 'user' ? 'out' : 'in');
    if (opts && opts.html) div.innerHTML = opts.html; else div.innerHTML = renderRich(texte);
    chatBody.appendChild(div);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  async function askAwa(question) {
    const q = (question || '').trim();
    if (!q || chatBusy) return;
    chatBusy = true;
    if (chatSend) chatSend.disabled = true;
    if (chatInput) chatInput.value = '';
    addChat('user', q);
    const typing = document.createElement('div');
    typing.className = 'bubble in';
    typing.innerHTML = '<span class="typing"><span></span><span></span><span></span></span>';
    chatBody.appendChild(typing);
    chatBody.scrollTop = chatBody.scrollHeight;

    const payload = { tenant_slug: 'studio-agence', agent_key: 'whatsapp', message: q, session_id: demoSession, canal: 'demo', contact_nom: 'Visiteur démo' };
    let reply = '';
    try {
      const r = await fetch(N8N_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (r.ok) {
        const j = await r.json();
        reply = String(j.reply || '').trim();
      }
    } catch (e) { /* fallback Edge */ }
    if (!reply) {
      try {
        const r2 = await fetch(EDGE + '/agence-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const j2 = await r2.json();
        reply = String(j2.reply || '').trim();
      } catch (e2) { /* message humain */ }
    }
    typing.remove();
    if (!reply) {
      reply = "Je n'arrive pas à répondre pour le moment. Écrivez-nous directement sur WhatsApp : " + WHATSAPP + " — nous répondons vite.";
    }
    addChat('assistant', reply);
    chatBusy = false;
    if (chatSend) chatSend.disabled = false;
    if (chatInput) chatInput.focus({ preventScroll: true });
  }

  if (chatForm) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      askAwa(chatInput ? chatInput.value : '');
    });
  }
  if (chatSuggest) {
    chatSuggest.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-q]');
      if (btn) askAwa(btn.getAttribute('data-q'));
    });
  }

  /* ---------- onboarding form ---------- */
  const leadForm = $('#lead-form');
  const result = $('#form-result');
  if (leadForm) {
    leadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!result) return;
      result.hidden = true;
      result.className = 'form-result';
      const data = Object.fromEntries(new FormData(leadForm).entries());
      if (data.honeypot) return;
      if (!data.nom || String(data.nom).trim().length < 2) return showFormError('Renseignez votre nom.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(data.email || ''))) return showFormError('Renseignez un e-mail valide.');
      if (String(data.telephone || '').replace(/\D/g, '').length < 6) return showFormError('Renseignez un numéro WhatsApp valide.');
      if (!data.entreprise || String(data.entreprise).trim().length < 2) return showFormError('Renseignez le nom de votre entreprise.');
      if (!data.besoin || String(data.besoin).trim().length < 10) return showFormError('Décrivez votre besoin en quelques mots (10 caractères minimum).');
      if (!data.consent) return showFormError('Merci d’accepter d’être recontacté.');
      const btn = $('#lead-submit');
      if (btn) { btn.disabled = true; btn.innerHTML = 'Création de votre espace…'; }
      try {
        const r = await fetch(EDGE + '/agence-lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.error || 'Demande impossible');
        // Paiement / activation : Starter, Business, Scale
        let checkout = null;
        if (['starter', 'business', 'scale'].includes(String(data.plan))) {
          try {
            const cr = await fetch(EDGE + '/agence-checkout', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                tenant_id: j.tenant_id, email: data.email, nom: data.nom,
                plan_code: data.plan, billing: currentBilling,
                pays_code: data.pays === 'autre' ? 'US' : data.pays,
              }),
            });
            const cj = await cr.json().catch(() => ({}));
            if (cr.ok && cj.success) checkout = cj;
          } catch (_) { checkout = null; }
        }
        result.className = 'form-result ok';
        const planLabel = (PLANS.find((x) => x.code === data.plan)?.nom || data.plan || '');
        const billingLabel = currentBilling === 'annuel' ? 'annuel (−20 %)' : 'mensuel';
        let html = `<strong>Bienvenue${data.nom ? ' ' + esc(String(data.nom).split(' ')[0]) : ''} 🎉</strong><br>Votre espace Studio Agence <strong>${esc(j.reference || '')}</strong> est créé${checkout && checkout.admin ? ' — <strong>accès administrateur activé gratuitement</strong>' : ` (essai / pack ${esc(planLabel)} ${billingLabel})`}.`;
        if (checkout && checkout.admin) {
          html += `<br>Votre compte administrateur contourne le paiement : tous les agents peuvent être testés.`;
        } else if (checkout && checkout.checkout_url) {
          html += `<br><strong>Paiement sécurisé ${esc(checkout.provider === 'saspay' ? 'SasPay' : 'YouCan Pay')}</strong> : ${esc(fmtPrice(checkout.montant, checkout.devise))} (${billingLabel}). Redirection vers la page de paiement…`;
          setTimeout(() => { window.location.href = checkout.checkout_url; }, 1200);
        } else {
          html += `<br>On vous contacte sous 24h ouvrées pour connecter vos comptes. Une question ? <a href="${WHATSAPP}?text=${encodeURIComponent('Bonjour, je viens de créer mon espace Studio Agence ' + (j.reference || ''))}" target="_blank" rel="noopener">WhatsApp +212 691 601 509</a>.`;
        }
        if (j.espace_url || j.telegram_url) {
          html += `<div style="margin-top:10px;padding:9px 11px;background:#f1f7f4;border:1px solid #cfe3d9;border-radius:10px;font-size:11.5px"><strong>Vos accès sont prêts :</strong> ${j.espace_url ? `<a href="${esc(j.espace_url)}" target="_blank" rel="noopener" style="color:#0f5c44;font-weight:800">Ouvrir mon espace client</a>` : ''}${j.telegram_url ? ` · <a href="${esc(j.telegram_url)}" target="_blank" rel="noopener" style="color:#0f5c44;font-weight:800">Connecter Telegram</a>` : ''}${j.telegram_link_code ? ` <span style="color:#5b6878">(code ${esc(j.telegram_link_code)})</span>` : ''}</div>`;
        }
        if (j.snippet) {
          html += `<div style="margin-top:12px;padding-top:10px;border-top:1px dashed #b9dccd"><strong>Votre widget Chatbot site est prêt.</strong><br><span style="font-size:10px;color:#5b6878">Copiez ce code et collez-le juste avant &lt;/body&gt; sur votre site (Shopify, YouCan, WordPress…) :</span><pre style="margin:7px 0;padding:9px;background:#0b3b2e;color:#f6e7b8;border-radius:9px;font-size:9.5px;white-space:pre-wrap;word-break:break-all;user-select:all">${esc(j.snippet)}</pre><span style="font-size:10px;color:#5b6878">Clé widget : <code>${esc(j.widget_key || '')}</code> — ne la partagez pas publiquement en dehors de votre site.</span></div>`;
        }
        result.innerHTML = html;
        result.hidden = false;
        leadForm.reset();
        const sel = $('#plan-select');
        if (sel) sel.value = 'starter';
        const paysSel = $('#lead-form [name="pays"]');
        if (paysSel) paysSel.value = 'MA';
        syncCurrencyFromCountry('MA');
        result.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (err) {
        showFormError((err && err.message ? err.message : 'Demande impossible') + " — réessayez ou écrivez-nous sur WhatsApp.");
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = 'Créer mon espace en essai <span>→</span>'; }
      }
    });
  }
  function showFormError(msg) {
    if (!result) return;
    result.hidden = false;
    result.className = 'form-result err';
    result.textContent = msg;
    result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }


  /* ---------- pays -> devise ---------- */
  const paysSelect = leadForm ? leadForm.querySelector('[name="pays"]') : null;
  if (paysSelect) paysSelect.addEventListener('change', () => syncCurrencyFromCountry(paysSelect.value));

  /* ---------- liste d'attente VIP Meta ---------- */
  const waitlistForm = $('#waitlist-form');
  if (waitlistForm) {
    waitlistForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = $('#waitlist-result');
      const d = Object.fromEntries(new FormData(waitlistForm).entries());
      if (out) { out.hidden = true; out.className = 'form-result'; }
      if (!d.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(d.email))) { if (out) { out.hidden = false; out.className = 'form-result err'; out.textContent = 'Renseignez un e-mail valide.'; } return; }
      const btn = waitlistForm.querySelector('button[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = 'Inscription…'; }
      try {
        const r = await fetch(EDGE + '/agence-waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw new Error(j.error || 'Inscription impossible');
        if (out) { out.hidden = false; out.className = 'form-result ok'; out.innerHTML = `<strong>Vous êtes sur la liste VIP ✅</strong><br>Nous vous prévenons dès l’ouverture des agents Instagram &amp; WhatsApp (sous 7 jours). Aucun paiement, aucun engagement.`; }
        waitlistForm.reset();
      } catch (err) {
        if (out) { out.hidden = false; out.className = 'form-result err'; out.textContent = (err && err.message ? err.message : 'Inscription impossible') + ' — réessayez ou écrivez-nous sur WhatsApp.'; }
      } finally { if (btn) { btn.disabled = false; btn.textContent = 'Rejoindre la liste d’attente →'; } }
    });
  }

  /* ---------- retours paiement / renouvellement ---------- */
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('paiement') === 'ok') {
      toast('Paiement reçu — activation de votre abonnement en cours.');
    } else if (q.get('paiement') === 'ko') {
      toast('Paiement interrompu. Vous pouvez réessayer depuis le formulaire.');
    }
    if (q.get('renouveler')) {
      const target = $('#configurer');
      if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
    }
  } catch (_) {}

  loadCatalog();
})();

// ============================================================================
//  agence-lead — onboarding Studio Agence (public, anti-spam minimal)
//  Crée un tenant en essai + les agents du pack + le lead, sans paiement.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { amorcerConnaissances } from "../_shared/agence-auto.ts";

interface Corps {
  nom?: string;
  email?: string;
  telephone?: string;
  entreprise?: string;
  secteur?: string;
  pays?: string;
  plan?: string;
  agent_key?: string;
  besoin?: string;
  site_web?: string;
  ville?: string;
  honeypot?: string;
  consent?: boolean;
}

const PLANS: Record<string, number> = { starter: 1, business: 3, scale: 3, essentiel: 1, pro: 3, agence: 5, sur_mesure: 3 };

function slugifier(valeur: string): string {
  return valeur
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "client";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as Corps;
    if (String(corps.honeypot ?? "").trim() !== "") return json({ success: true });
    const nom = String(corps.nom ?? "").trim().slice(0, 90);
    const email = String(corps.email ?? "").trim().toLowerCase().slice(0, 160);
    const telephone = String(corps.telephone ?? "").trim().slice(0, 40);
    const entreprise = String(corps.entreprise ?? "").trim().slice(0, 120);
    const secteur = String(corps.secteur ?? "").trim().slice(0, 80);
    const pays = String(corps.pays ?? "MA").trim().slice(0, 40) || "MA";
    const plan = PLANS[String(corps.plan ?? "essentiel")] ? String(corps.plan ?? "essentiel") : "essentiel";
    const besoin = String(corps.besoin ?? "").trim().slice(0, 1500);
    const ville = String(corps.ville ?? "").trim().slice(0, 90);
    const siteWeb = String(corps.site_web ?? "").trim().slice(0, 240);
    const agentChoisi = String(corps.agent_key ?? "").trim();

    if (nom.length < 2) return erreur("Renseignez votre nom.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Renseignez un email valide.");
    if (telephone.replace(/\D/g, "").length < 6) return erreur("Renseignez un numéro WhatsApp valide.");
    if (!entreprise || entreprise.length < 2) return erreur("Renseignez le nom de votre entreprise.");

    const admin = adminClient();
    const { data: catalogue } = await admin
      .from("agence_catalog")
      .select("agent_key, nom, ordre, is_active")
      .eq("actif", true)
      .order("ordre", { ascending: true });
    const tous = ((catalogue ?? []) as Array<{ agent_key: string; nom: string; ordre: number; is_active: boolean }>)
      .filter((a) => a.is_active === true);
    if (!tous.length) return erreur("Catalogue des agents indisponible.", 503);

    // Phase 2 (Instagram / WhatsApp) : masquée jusqu'à validation Meta.
    if (agentChoisi && !tous.some((a) => a.agent_key === agentChoisi)) {
      return erreur("Cet agent sera disponible sous 7 jours (validation Meta en cours). Choisissez un agent ouvert : chatbot site, cerveau d'entreprise ou prospection B2B.", 400);
    }

    const nb = PLANS[plan] ?? 1;
    const choisis = tous.filter((a) => a.agent_key === agentChoisi);
    for (const a of tous) {
      if (choisis.length >= nb) break;
      if (!choisis.some((c) => c.agent_key === a.agent_key)) choisis.push(a);
    }

    const baseSlug = slugifier(entreprise);
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    const { data: tenant, error: errTenant } = await admin
      .from("agence_tenants")
      .insert({
        slug,
        nom_entreprise: entreprise,
        email,
        telephone,
        pays,
        secteur,
        site_web: siteWeb || null,
        ville: ville || null,
        plan,
        statut: "essai",
        objectif: besoin || null,
      })
      .select("id, widget_key, telegram_link_code")
      .single();
    if (errTenant || !tenant) {
      console.error("agence-lead tenant :", errTenant);
      return erreur("Impossible de créer votre espace pour le moment.", 500);
    }
    const tenantId = String(tenant.id);
    const widgetKey = String((tenant as { widget_key?: string }).widget_key ?? "");
    const telegramCode = String((tenant as { telegram_link_code?: string }).telegram_link_code ?? "");
    const telegramUrl = `https://t.me/StudiaAgentIAMaroc_bot?start=${telegramCode}`;
    const espaceUrl = `https://e-booklive.offboard-hub.com/app`;
    const snippet = `<script src="https://e-booklive.offboard-hub.com/studio-agence/widget.js" data-key="${widgetKey}" defer></script>`;

    const agents = choisis.map((a) => ({
      tenant_id: tenantId,
      agent_key: a.agent_key,
      nom: a.nom,
      statut: "actif",
      config: { source: "onboarding", plan, objectif: besoin || null },
    }));
    if (agents.length) await admin.from("agence_agents").insert(agents);

    // Automatisation : base de connaissances initiale (fiche + site web éventuel).
    let knowledgeAjoutes = 0;
    try {
      const amorce = await amorcerConnaissances(admin, tenantId, {
        entreprise, secteur, ville, pays, site_web: siteWeb, besoin, email, telephone,
        agents: choisis.map((a) => a.agent_key), plan,
      });
      knowledgeAjoutes = amorce.ajoutes;
    } catch (e) { console.error("agence-lead connaissances :", e); }

    await admin.from("agence_subscriptions").insert({
      tenant_id: tenantId,
      plan,
      montant: 0,
      devise: "MAD",
      statut: "essai",
      provider: "onboarding",
      expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    });

    await admin.from("agence_leads").insert({
      tenant_id: tenantId,
      nom,
      email,
      telephone,
      entreprise,
      besoin: `${besoin}${besoin ? " · " : ""}Agent demandé : ${agentChoisi || "à définir"} · Pack : ${plan}`,
      statut: "nouveau",
      source: "site_studio_agence",
      notes: `Pays : ${pays} · Secteur : ${secteur || "non précisé"}`,
    });

    // E-mail transactionnel via Resend (confirmation client + alerte équipe).
    try {
      const resend = Deno.env.get("RESEND_API_KEY") ?? "";
      if (resend) {
        const from = Deno.env.get("RESEND_FROM_EMAIL") ?? "e-booklive <bonjour@e-booklive.offboard-hub.com>";
        const htmlClient = `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#142033">
          <h2 style="color:#0f5c44">Bienvenue au Studio Agence, ${nom} 👋</h2>
          <p>Votre espace <strong>${entreprise}</strong> est créé en essai (pack ${plan}).</p>
          <p>Agents prévus : <strong>${choisis.map((a) => a.nom).join(", ")}</strong>.</p>
          <p>Référence : <strong>${tenantId.slice(0, 8).toUpperCase()}</strong></p>
          <p><strong>Votre chatbot site est prêt :</strong> copiez ce code juste avant <code>&lt;/body&gt;</code> sur votre site :</p>
          <pre style="background:#0b3b2e;color:#f6e7b8;padding:10px;border-radius:8px;font-size:11px;white-space:pre-wrap;word-break:break-all">${snippet}</pre>
          <p><strong>Cerveau d'entreprise (Telegram) :</strong> <a href="${telegramUrl}">connecter mon Telegram</a> — ou envoyez <code>/start ${telegramCode}</code> à @StudiaAgentIAMaroc_bot. Ensuite posez vos questions : l'agent répond à partir de vos informations.</p>
          <p><strong>Votre espace client :</strong> <a href="${espaceUrl}">${espaceUrl}</a> — connectez-vous avec votre e-mail (lien magique ou Google) pour ajouter vos documents, suivre vos leads et copier votre snippet. Aucun mot de passe à retenir.</p>
          <p>Notre équipe vous contacte sous 24h ouvrées pour la prospection B2B et les accès e-mail (BYOK). Une question ? <a href="https://wa.me/212691601509">WhatsApp +212 691 601 509</a></p>
          <p style="color:#7c8794;font-size:12px">Vous recevez ce message car vous avez demandé à être recontacté depuis studio-agence.</p></div>`;
        const htmlAdmin = `<div style="font-family:Arial,sans-serif"><h2>Nouveau lead Studio Agence</h2><p><strong>${entreprise}</strong> — ${nom} · ${email} · ${telephone} · ${pays}</p><p>Pack : ${plan} · Agent demandé : ${agentChoisi || "à définir"}</p><p>Besoin : ${besoin || "(non précisé)"}</p><p>Référence : ${tenantId.slice(0, 8).toUpperCase()}</p></div>`;
        for (const [to, subject, html] of [[email, `Votre espace Studio Agence ${tenantId.slice(0, 8).toUpperCase()} est prêt`, htmlClient], ["bonjour@e-booklive.offboard-hub.com", `Nouveau lead Studio Agence — ${entreprise}`, htmlAdmin]] as Array<[string, string, string]>) {
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from, to: [to], subject, html }),
            signal: AbortSignal.timeout(15_000),
          }).catch(() => null);
        }
      }
    } catch (e) {
      console.error("agence-lead email :", e);
    }

    return json({
      success: true,
      reference: tenantId.slice(0, 8).toUpperCase(),
      tenant_id: tenantId,
      widget_key: widgetKey,
      snippet,
      telegram_link_code: telegramCode,
      telegram_url: telegramUrl,
      espace_url: espaceUrl,
      knowledge_added: knowledgeAjoutes,
      agents: choisis.map((a) => a.agent_key),
      plan,
      message: "Votre espace Studio Agence est créé en essai. Nous vous contactons sous 24h ouvrées pour connecter vos comptes.",
    });
  } catch (e) {
    console.error("agence-lead :", e);
    return erreur("Demande impossible pour le moment. Écrivez-nous sur WhatsApp.", 500);
  }
});

// agence-prospection — automatisation Prospection B2B (Google Places + Agent Reach + e-mails).
// Protégée par x-cron-key (RESEARCH_API_KEY ou CRON_SECRET). Aucun secret renvoyé.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";
import { lireSite, extraireEmails, texteDeHtml } from "../_shared/agence-auto.ts";
import { lireClesClient, lireEndpointsIA, appelEndpointIA } from "../_shared/byok.ts";

const ADMIN_EMAIL = "fadimatatoure351@gmail.com";
const FROM = Deno.env.get("RESEND_FROM_EMAIL") ?? "e-booklive <bonjour@e-booklive.offboard-hub.com>";
const LIMITE_ENVOI_DEFAUT = 5;

async function saToken(scope = "https://www.googleapis.com/auth/cloud-platform", saJson?: string | null): Promise<string | null> {
  try {
    const raw = saJson || (Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? "");
    if (!raw) return null;
    const sa = JSON.parse(raw) as Record<string, string>;
    const key = await importPKCS8(sa.private_key, "RS256");
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(sa.client_email)
      .setAudience(sa.token_uri || "https://oauth2.googleapis.com/token")
      .setIssuedAt(now).setExpirationTime(now + 3600).sign(key);
    const r = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.access_token ? String(j.access_token) : null;
  } catch (e) { console.error("prospection SA:", e); return null; }
}

async function chercherPlaces(token: string, query: string, max = 8, placesKey?: string) {
  try {
    const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: placesKey ? { "X-Goog-Api-Key": placesKey, "Content-Type": "application/json", "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.primaryTypeDisplayName" } : { Authorization: "Bearer " + token, "Content-Type": "application/json", "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.primaryTypeDisplayName" },
      body: JSON.stringify({ textQuery: query, languageCode: "fr", maxResultCount: max }),
      signal: AbortSignal.timeout(25_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("places:", r.status, j.error?.message); return []; }
    return (j.places || []) as Array<Record<string, any>>;
  } catch (e) { console.error("places:", e); return []; }
}

async function rechercheAgentReach(query: string) {
  try {
    const key = Deno.env.get("RESEARCH_API_KEY") ?? "";
    if (!key) return [];
    const r = await fetch("https://relay.e-booklive.offboard-hub.com/research", {
      method: "POST", headers: { "Content-Type": "application/json", "x-research-key": key },
      body: JSON.stringify({ mode: "search", query: query.slice(0, 280), limit: 3 }),
      signal: AbortSignal.timeout(40_000),
    });
    const j = await r.json().catch(() => ({}));
    const out = j.results || j.data?.results || j.data?.items || [];
    return Array.isArray(out) ? out.slice(0, 3) : [];
  } catch (e) { console.error("agent-reach:", e); return []; }
}

async function genererEmail(tenant: Record<string, any>, prospect: Record<string, any>, cleDeep?: string, endpoint?: any, consignes?: string): Promise<{ objet: string; corps: string }> {
  const cle = (cleDeep || Deno.env.get("DEEPSEEK_API_KEY") || "").trim();
  const secours = {
    objet: `${prospect.entreprise} — une idée pour développer votre activité`,
    corps: `Bonjour,\n\nJe me permets de vous contacter au sujet de ${prospect.entreprise}. Je suis ${tenant.nom_entreprise}${tenant.secteur ? " (" + tenant.secteur + ")" : ""}${tenant.ville ? " à " + tenant.ville : ""}. ${tenant.objectif ? tenant.objectif : "Nous aidons les entreprises de votre secteur à gagner du temps et à mieux convertir leurs prospects."}\n\nSeriez-vous disponible pour un échange de 10 minutes cette semaine ?\n\nBien cordialement,\n${tenant.nom_entreprise}\n${tenant.email || ""} ${tenant.telephone || ""}`,
  };
  // BYOK universel : endpoint IA personnalisé prioritaire.
  if (endpoint) {
    try {
      const txt = await appelEndpointIA(endpoint, "Tu écris des e-mails de prospection B2B courts, personnalisés, honnêtes, en français, sans promesse mensongère. Réponds uniquement en JSON {\"objet\":\"...\",\"corps\":\"...\"}. Le corps fait 70 à 120 mots, avec une seule question finale (proposer un échange de 10 minutes)." + (consignes ? "\nConsignes du client : " + consignes : ""), `Émetteur : ${tenant.nom_entreprise} (${tenant.secteur || "PME"}${tenant.ville ? ", " + tenant.ville : ""}). Offre / objectif : ${tenant.objectif || "solutions pour PME"}. Contact : ${tenant.email || ""} ${tenant.telephone || ""}.\nDestinataire : ${prospect.entreprise}, ${prospect.adresse || ""}, ${prospect.telephone || ""}.\nÉcris l'e-mail personnalisé.`, 700);
      const propre = txt.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      const o = JSON.parse(propre);
      if (o && o.objet && o.corps) return { objet: String(o.objet).slice(0, 160), corps: String(o.corps).slice(0, 2500) };
    } catch (e) { console.error("Custom email:", e); }
  }
  if (!cle) return secours;
  try {
    const r = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cle },
      body: JSON.stringify({
        model: Deno.env.get("DEEPSEEK_MODEL") ?? "deepseek-chat",
        temperature: 0.6, max_tokens: 700,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Tu écris des e-mails de prospection B2B courts, personnalisés, honnêtes, en français, sans promesse mensongère. Réponds uniquement en JSON {\"objet\":\"...\",\"corps\":\"...\"}. Le corps fait 70 à 120 mots, avec une seule question finale (proposer un échange de 10 minutes)." + (consignes ? "\nConsignes du client : " + consignes : "") },
          { role: "user", content: `Émetteur : ${tenant.nom_entreprise} (${tenant.secteur || "PME"}${tenant.ville ? ", " + tenant.ville : ""}). Offre / objectif : ${tenant.objectif || "solutions pour PME"}. Contact : ${tenant.email || ""} ${tenant.telephone || ""}.\nDestinataire : ${prospect.entreprise}, ${prospect.adresse || ""}, ${prospect.telephone || ""}.\nÉcris l'e-mail personnalisé.` },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const j = await r.json().catch(() => ({}));
    const txt = String(j?.choices?.[0]?.message?.content ?? "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const o = JSON.parse(txt);
    if (o && o.objet && o.corps) return { objet: String(o.objet).slice(0, 160), corps: String(o.corps).slice(0, 2500) };
  } catch (e) { console.error("DeepSeek email:", e); }
  return secours;
}

function htmlEmail(corps: string, tenant: Record<string, any>) {
  const echappe = (s: string) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#142033;line-height:1.65">${echappe(corps).split(/\n+/).map((p) => `<p>${p}</p>`).join("")}<hr style="border:0;border-top:1px solid #e8dfcc;margin:18px 0"><p style="font-size:11px;color:#7c8794">${echappe(tenant.nom_entreprise || "")} — ${echappe(tenant.email || "")} ${echappe(tenant.telephone || "")}. Vous recevez ce message professionnel ; répondez « STOP » pour ne plus être contacté.</p></div>`;
}

async function envoyerResend(to: string, tenant: Record<string, any>, objet: string, corps: string, cleResend?: string) {
  const cle = (cleResend || Deno.env.get("RESEND_API_KEY") || "").trim();
  if (!cle) return { ok: false, error: "RESEND_API_KEY absente" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: "Bearer " + cle, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: tenant.email || undefined, subject: objet, html: htmlEmail(corps, tenant) }),
      signal: AbortSignal.timeout(20_000),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, id: j.id } : { ok: false, error: String(j.message || ("HTTP " + r.status)).slice(0, 160) };
  } catch (e) { return { ok: false, error: String(e).slice(0, 160) }; }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const key = req.headers.get("x-cron-key") ?? "";
  const allowed = [Deno.env.get("RESEARCH_API_KEY") ?? "", Deno.env.get("CRON_SECRET") ?? ""].filter(Boolean);
  if (!key || !allowed.includes(key)) return erreur("Non autorisé.", 401);
  try {
    const corps = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
    const url = new URL(req.url);
    const dryRunForce = corps.dry_run === true || url.searchParams.get("dry_run") === "1";
    const slugFiltre = String(corps.tenant_slug ?? url.searchParams.get("tenant_slug") ?? "").trim();
    const maxEnvoi = Math.min(10, Math.max(1, Number(corps.max_send ?? LIMITE_ENVOI_DEFAUT) || LIMITE_ENVOI_DEFAUT));
    const admin = adminClient();

    let reqTenants = admin.from("agence_tenants").select("id,slug,nom_entreprise,email,telephone,plan,statut,pays,ville,secteur,site_web,objectif,prospection_active").eq("prospection_active", true).in("statut", ["essai", "actif"]);
    if (slugFiltre) reqTenants = reqTenants.eq("slug", slugFiltre);
    const { data: tenants } = await reqTenants.limit(12);
    if (!tenants || !tenants.length) return json({ success: true, tenants: 0, message: "Aucun tenant éligible.", details: [] });

    const token = await saToken();

    const resultats: Array<Record<string, unknown>> = [];
    for (const tenant of tenants as Array<Record<string, any>>) {
      // Vérifier l'agent Prospection B2B
      const { data: agentRow } = await admin.from("agence_agents").select("agent_key").eq("tenant_id", tenant.id).eq("agent_key", "prospection_b2b").maybeSingle();
      if (!agentRow) { resultats.push({ tenant: tenant.slug, skipped: "agent prospection_b2b absent" }); continue; }
      if (["studio-agence", "demo-app-review"].includes(String(tenant.slug)) || /@e-booklive\.offboard-hub\.com$/i.test(String(tenant.email || ""))) { resultats.push({ tenant: tenant.slug, skipped: "tenant interne" }); continue; }
      if (!tenant.secteur || String(tenant.secteur).trim().length < 3) { resultats.push({ tenant: tenant.slug, skipped: "secteur manquant" }); continue; }
      // Abonnement actif ? (sinon brouillons seulement)
      const { data: subs } = await admin.from("subscriptions").select("status,expires_at").eq("tenant_id", tenant.id).eq("status", "active").limit(1);
      const actif = (subs && subs.length && (!subs[0].expires_at || new Date(subs[0].expires_at).getTime() > Date.now())) || String(tenant.email || "").toLowerCase() === ADMIN_EMAIL;
      const send = !dryRunForce && actif;
      const query = [tenant.secteur || "entreprise", tenant.ville || "", tenant.pays || ""].filter(Boolean).join(" ").trim();
      if (query.length < 3) { resultats.push({ tenant: tenant.slug, skipped: "secteur/ville manquant" }); continue; }

      // BYOK : clés propres du client (Places, compte de service, DeepSeek, Resend).
      const cles = await lireClesClient(admin, String(tenant.id));
      const endpointsByok = await lireEndpointsIA(admin, String(tenant.id));
      const { data: cfgProspection } = await admin.from("agent_configs").select("config").eq("client_id", tenant.id).eq("agent", "prospection_b2b").maybeSingle();
      const consignesProspection = cfgProspection?.config ? [cfgProspection.config.objectif ? `Objectif : ${cfgProspection.config.objectif}` : "", cfgProspection.config.ton ? `Ton : ${cfgProspection.config.ton}` : "", cfgProspection.config.instructions ? `Instructions : ${cfgProspection.config.instructions}` : ""].filter(Boolean).join(" | ") : "";
      let placesToken = token;
      if (cles.google_service_account && !cles.places) {
        const tClient = await saToken("https://www.googleapis.com/auth/cloud-platform", cles.google_service_account);
        if (tClient) placesToken = tClient;
      }
      const places = await chercherPlaces(placesToken, query, 8, cles.places);
      const reach = await rechercheAgentReach(query);
      const { data: existants } = await admin.from("agence_prospects").select("entreprise,telephone,email").eq("tenant_id", tenant.id);
      const deja = new Set((existants || []).map((x: any) => `${String(x.entreprise || "").toLowerCase()}|${String(x.telephone || "").replace(/\D/g, "")}`));
      let nouveaux = 0, brouillons = 0, envoyes = 0, sansEmail = 0, echecs = 0;

      for (const p of places) {
        const entreprise = String(p.displayName?.text || "").trim().slice(0, 160);
        const tel = String(p.nationalPhoneNumber || p.internationalPhoneNumber || "").trim().slice(0, 40);
        if (!entreprise) continue;
        const cle = `${entreprise.toLowerCase()}|${tel.replace(/\D/g, "")}`;
        if (deja.has(cle)) continue;
        deja.add(cle);
        let email = "", site = String(p.websiteUri || "").trim().slice(0, 240);
        if (site) {
          const lu = await lireSite(site);
          if (lu.ok && lu.texte) {
            const mails = extraireEmails(lu.texte);
            if (mails.length) email = mails[0];
            if (!email) {
              // essayer les pages contact / mentions légales / à propos
              for (const suffixe of ["/contact", "/mentions-legales", "/a-propos", "/nous-contacter"]) {
                const page = await lireSite(site.replace(/\/$/, "") + suffixe);
                if (page.ok && page.texte) { const m2 = extraireEmails(page.texte); if (m2.length) { email = m2[0]; break; } }
              }
            }
          }
        }
        const adresse = String(p.formattedAddress || "").slice(0, 220);
        const meta = {
          place_id: p.id || null, rating: p.rating ?? null, avis: p.userRatingCount ?? null,
          type: p.primaryTypeDisplayName?.text || null, research: reach.map((r: any) => ({ title: r.title || r.name || "", url: r.url || r.link || "" })).slice(0, 3),
          agent_reach: reach.length ? "ok" : "aucun",
        };
        const { data: inserted, error } = await admin.from("agence_prospects").insert({
          tenant_id: tenant.id, entreprise, telephone: tel || null, email: email || null,
          ville: tenant.ville || null, adresse: adresse || null, site_web: site || null,
          source: "google_places", secteur: tenant.secteur || null,
          statut: email ? "brouillon" : "a_qualifier", metadata: meta,
        }).select("id").single();
        if (error || !inserted) { console.error("prospection insert:", error?.message); continue; }
        nouveaux++;
        if (!email) { sansEmail++; continue; }

        const mail = await genererEmail(tenant, { entreprise, adresse, telephone: tel }, cles.deepseek, endpointsByok[0], consignesProspection);
        let statut = "brouillon", sentAt: string | null = null, erreurTxt: string | null = null;
        if (send && envoyes < maxEnvoi) {
          const envoi = await envoyerResend(email, tenant, mail.objet, mail.corps, cles.resend);
          if (envoi.ok) { statut = "email_envoye"; sentAt = new Date().toISOString(); envoyes++; }
          else { erreurTxt = envoi.error || "envoi impossible"; echecs++; }
        } else { brouillons++; }
        await admin.from("agence_prospects").update({ email_objet: mail.objet, email_corps: mail.corps, statut, sent_at: sentAt, erreur: erreurTxt }).eq("id", inserted.id);
      }
      resultats.push({ tenant: tenant.slug, entreprise: tenant.nom_entreprise, actif, mode: send ? "envoi" : "brouillons", query, places: places.length, agent_reach: reach.length, nouveaux, brouillons, envoyes, sans_email: sansEmail, echecs, byok: Object.keys(cles).concat(endpointsByok.map((e) => "custom:" + e.nom)) });
    }
    return json({ success: true, at: new Date().toISOString(), tenants: resultats.length, details: resultats });
  } catch (e) {
    console.error("agence-prospection:", e);
    return erreur("Erreur interne prospection.", 500);
  }
});

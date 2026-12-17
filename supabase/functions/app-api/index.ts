// app-api — espace client /app Phase 1 (multi-tenant strict, JWT membre).
// Toutes les actions résolvent le client via le membre authentifié ; jamais via un client_id fourni.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";
import { lireSite } from "../_shared/agence-auto.ts";
import { consommerQuota } from "../_shared/rate-limit.ts";

const BASE = (Deno.env.get("SITE_URL") ?? "https://e-booklive.offboard-hub.com").replace(/\/+$/, "");
const AGENT_KEYS = ["chatbot_site", "prospection_b2b", "cerveau_entreprise"];
const AGENT_LABELS: Record<string, string> = { chatbot_site: "Chatbot site web", prospection_b2b: "Prospection B2B", cerveau_entreprise: "Cerveau d’entreprise" };
const AGENT_DESCS: Record<string, string> = {
  chatbot_site: "Répond à vos visiteurs 24h/24, présente vos offres et capture les demandes.",
  prospection_b2b: "Trouve des prospects locaux, rédige et envoie des e-mails personnalisés.",
  cerveau_entreprise: "Répond à partir de vos documents et procédures, sur Telegram ou en interne.",
};
const ROLES = ["owner", "admin", "membre"];
const MAX_KNOWLEDGE = 60;

function esc(v: unknown): string { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); }

async function envoyerEmail(to: string, sujet: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const cle = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM_EMAIL") ?? "Studio Agence <bonjour@e-booklive.offboard-hub.com>").trim();
  if (!cle || !to) return { ok: false, error: "Resend non configuré." };
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cle }, body: JSON.stringify({ from, to: [to], subject: sujet, html }), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { ok: false, error: `Resend ${r.status}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e instanceof Error ? e.message : e) }; }
}

async function trouverAuthUser(admin: any, email: string): Promise<any | null> {
  try {
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) break;
      const u = data.users.find((x: any) => String(x.email || "").toLowerCase() === email);
      if (u) return u;
      if (data.users.length < 200) break;
    }
  } catch (e) { console.error("trouverAuthUser:", e); }
  return null;
}

async function contexte(req: Request): Promise<{ user: any; admin: any; member: any; tenant: any; clientId: string; role: string } | { error: string; status: number }> {
  const user = await utilisateurCourant(req);
  if (!user) return { error: "Connexion requise.", status: 401 };
  const admin = adminClient();
  // Phase 3 — multi-clients : activer toutes les invitations en attente pour cet e-mail.
  if (user.email) {
    const { data: invs } = await admin.from("members").select("id").ilike("invited_email", user.email).eq("statut", "invite");
    for (const inv of (invs || [])) await admin.from("members").update({ user_id: user.id, statut: "actif" }).eq("id", (inv as any).id);
  }
  const { data: memberships } = await admin.from("members").select("id,client_id,user_id,role,statut,invited_email").eq("user_id", user.id).eq("statut", "actif").order("created_at", { ascending: true });
  let member: any = null;
  const demande = String(req.headers.get("x-client-id") || "").trim();
  if (demande) {
    member = (memberships || []).find((m: any) => String(m.client_id) === demande) || null;
    if (!member) return { error: "Espace client introuvable ou accès non autorisé.", status: 404 };
  } else if ((memberships || []).length) {
    member = memberships![0];
  }
  if (!member && user.email) {
    // Première connexion d'un client existant sans membres : devient owner (e-mail vérifié).
    const { data: tenantExist } = await admin.from("agence_tenants").select("id").ilike("email", user.email).order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (tenantExist) {
      const { count } = await admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", tenantExist.id);
      if (!count) {
        const { data: cree } = await admin.from("members").insert({ client_id: tenantExist.id, user_id: user.id, role: "owner", statut: "actif", invited_email: user.email }).select("id,client_id,user_id,role,statut,invited_email").single();
        member = cree;
      }
    }
  }
  if (!member) return { error: "Aucun espace client associé à cet e-mail. Utilisez l’e-mail de votre espace ou contactez-nous.", status: 404 };
  const { data: tenant } = await admin.from("agence_tenants").select("*").eq("id", member.client_id).maybeSingle();
  if (!tenant) return { error: "Espace client introuvable.", status: 404 };
  return { user, admin, member, tenant, clientId: String(member.client_id), role: String(member.role) };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const ctx = await contexte(req);
  if ("error" in ctx) return erreur(ctx.error, ctx.status);
  const { user, admin, member, tenant, clientId, role } = ctx;
  const estAdmin = role === "owner" || role === "admin";
  const estOwner = role === "owner";
  if (!(await consommerQuota(admin, `app:${user.id}`, 240, 300))) return erreur("Trop de requêtes. Réessayez dans quelques minutes.", 429);
  const audit = async (action: string, cible: string | null, details: Record<string, any> = {}) => {
    await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action, cible, details });
  };
  try {
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const p: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(p.action ?? "me").toLowerCase();

    if (action === "me") {
      const [profileR, subR, agentsR, configsR, kCount, srcCount, leadCount, convCount, msgCount, ticketOpen, memberCount, keyCount, endCount, recentAudit, recentLeads] = await Promise.all([
        admin.from("client_profiles").select("*").eq("client_id", clientId).maybeSingle(),
        admin.from("subscriptions").select("plan_id,billing,montant,devise,provider,status,starts_at,expires_at,paid_at,created_at").eq("tenant_id", clientId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("agence_agents").select("id,agent_key,nom,statut,config").eq("tenant_id", clientId),
        admin.from("agent_configs").select("agent,config,updated_at").eq("client_id", clientId),
        admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", clientId),
        admin.from("client_sources").select("id", { count: "exact", head: true }).eq("client_id", clientId),
        admin.from("agence_leads").select("id", { count: "exact", head: true }).eq("tenant_id", clientId),
        admin.from("agence_conversations").select("id", { count: "exact", head: true }).eq("tenant_id", clientId),
        admin.from("agence_messages").select("id", { count: "exact", head: true }).eq("tenant_id", clientId),
        admin.from("tickets").select("id", { count: "exact", head: true }).eq("client_id", clientId).in("statut", ["ouvert", "en_cours"]),
        admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("statut", "actif"),
        admin.from("client_api_keys").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("statut", "valide"),
        admin.from("client_ai_endpoints").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("statut", "valide"),
        admin.from("audit_log").select("id,action,cible,details,created_at,user_id").eq("client_id", clientId).order("created_at", { ascending: false }).limit(8),
        admin.from("agence_leads").select("id,nom,entreprise,besoin,statut,source,created_at").eq("tenant_id", clientId).order("created_at", { ascending: false }).limit(4),
      ]);
      const { data: mesMems } = await admin.from("members").select("client_id,role").eq("user_id", user.id).eq("statut", "actif").order("created_at", { ascending: true });
      const mesIds = (mesMems || []).map((m: any) => m.client_id);
      const { data: mesTenants } = mesIds.length ? await admin.from("agence_tenants").select("id,nom_entreprise,slug").in("id", mesIds) : { data: [] };
      const spaces = (mesMems || []).map((m: any) => { const tn = (mesTenants || []).find((x: any) => x.id === m.client_id); return { id: m.client_id, nom_entreprise: tn?.nom_entreprise || "", slug: tn?.slug || "", role: m.role }; });
      const configMap = new Map((configsR.data || []).map((c: any) => [c.agent, c]));
      const agents = AGENT_KEYS.map((k) => {
        const row = (agentsR.data || []).find((a: any) => a.agent_key === k);
        return { key: k, nom: AGENT_LABELS[k], description: AGENT_DESCS[k], statut: row?.statut || "inactif", config: configMap.get(k)?.config || {}, updated_at: configMap.get(k)?.updated_at || null };
      });
      return json({ success: true, context: {
        user: { id: user.id, email: user.email || "", prenom: (profileR.data as any)?.prenom || "" },
        spaces,
        client: { id: tenant.id, nom_entreprise: tenant.nom_entreprise, slug: tenant.slug, email: tenant.email, telephone: tenant.telephone, ville: tenant.ville, secteur: tenant.secteur, site_web: tenant.site_web, plan: tenant.plan, statut: tenant.statut, pays: tenant.pays, objectif: tenant.objectif, widget_enabled: tenant.widget_enabled, created_at: tenant.created_at },
        member: { role, label: role === "owner" ? "Propriétaire" : role === "admin" ? "Administrateur" : "Membre" },
        onboarding: profileR.data || null,
        subscription: subR.data || null,
        agents,
        counts: { knowledge: kCount.count || 0, sources: srcCount.count || 0, leads: leadCount.count || 0, conversations: convCount.count || 0, messages: msgCount.count || 0, tickets_open: ticketOpen.count || 0, members: memberCount.count || 0, api_keys: keyCount.count || 0, ai_endpoints: endCount.count || 0, max_knowledge: MAX_KNOWLEDGE },
        recent_activity: recentAudit.data || [], recent_leads: recentLeads.data || [],
      } });
    }

    if (action === "onboarding") {
      const outils = Array.isArray(p.outils) ? p.outils.map((x: any) => String(x).slice(0, 50)).filter(Boolean).slice(0, 15) : [];
      const documents = Array.isArray(p.documents) ? p.documents.map((x: any) => String(x).slice(0, 50)).filter(Boolean).slice(0, 15) : [];
      const canaux = Array.isArray(p.canaux) ? p.canaux.map((x: any) => String(x).slice(0, 50)).filter(Boolean).slice(0, 12) : [];
      const lang = ["fr", "en", "ar"].includes(String(p.lang)) ? String(p.lang) : "fr";
      if (!outils.length && !documents.length && !canaux.length) return erreur("Répondez à au moins une des trois questions.", 400);
      const { data, error } = await admin.from("client_profiles").upsert({ client_id: clientId, outils, documents, canaux, lang, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: "client_id" }).select("*").single();
      if (error) { console.error("app-api onboarding:", error.message); return erreur("Enregistrement impossible.", 500); }
      await audit("onboarding_complete", clientId, { outils: outils.length, documents: documents.length, canaux: canaux.length });
      return json({ success: true, onboarding: data, message: "Merci ! Votre onboarding est enregistré." });
    }

    if (action === "agent_config_save") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const agent = String(p.agent ?? "");
      if (!AGENT_KEYS.includes(agent)) return erreur("Agent inconnu.", 400);
      const config = {
        objectif: String(p.objectif ?? "").trim().slice(0, 600),
        ton: String(p.ton ?? "").trim().slice(0, 200),
        instructions: String(p.instructions ?? "").trim().slice(0, 3000),
      };
      const { data, error } = await admin.from("agent_configs").upsert({ client_id: clientId, agent, config, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "client_id,agent" }).select("*").single();
      if (error) { console.error("app-api agent_config_save:", error.message); return erreur("Enregistrement impossible.", 500); }
      await audit("agent_config_update", agent, { objectif: !!config.objectif, ton: !!config.ton, instructions: config.instructions.length });
      return json({ success: true, config: data, message: "Configuration de l’agent enregistrée." });
    }

    if (action === "sources_list") {
      const { data, error } = await admin.from("client_sources").select("id,type,nom,url,taille,statut,erreur,collection_id,created_at").eq("client_id", clientId).order("created_at", { ascending: false }).limit(100);
      if (error) return erreur("Lecture des sources impossible.", 500);
      const { count } = await admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", clientId);
      return json({ success: true, sources: data || [], knowledge_count: count || 0, max_knowledge: MAX_KNOWLEDGE });
    }

    if (action === "source_add_text") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const titre = String(p.titre ?? "").trim().slice(0, 140);
      const contenu = String(p.contenu ?? "").trim().slice(0, 9000);
      if (titre.length < 2) return erreur("Donnez un titre à la source.", 400);
      if (contenu.length < 20) return erreur("Le contenu est trop court (20 caractères minimum).", 400);
      const { count } = await admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", clientId);
      if ((count || 0) >= MAX_KNOWLEDGE) return erreur(`Limite de ${MAX_KNOWLEDGE} connaissances atteinte.`, 400);
      const { data: coll, error: cErr } = await admin.from("knowledge_collections").insert({ client_id: clientId, nom: "Source — " + titre.slice(0, 100), description: "Ajoutée depuis Mon espace" }).select("id").single();
      if (cErr) return erreur("Création de la collection impossible.", 500);
      const { error: sErr } = await admin.from("client_sources").insert({ client_id: clientId, type: "txt", nom: titre, taille: contenu.length, statut: "indexe", collection_id: coll.id });
      if (sErr) { await admin.from("knowledge_collections").delete().eq("id", coll.id); return erreur("Enregistrement de la source impossible.", 500); }
      const { error: kErr } = await admin.from("agence_knowledge").insert({ tenant_id: clientId, collection_id: coll.id, titre, contenu, source: "app", tags: ["mon-espace"] });
      if (kErr) { console.error("app-api source_add_text knowledge:", kErr.message); return erreur("Indexation impossible.", 500); }
      await audit("source_add_text", coll.id, { titre, taille: contenu.length });
      return json({ success: true, message: "Source texte ajoutée : vos agents peuvent l’utiliser." });
    }

    if (action === "source_add_url") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const lien = String(p.url ?? "").trim();
      if (!/^https:\/\/[^\s]+$/i.test(lien)) return erreur("URL HTTPS invalide.", 400);
      const { count } = await admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", clientId);
      if ((count || 0) >= MAX_KNOWLEDGE) return erreur(`Limite de ${MAX_KNOWLEDGE} connaissances atteinte.`, 400);
      const lu = await lireSite(lien);
      if (!lu.ok || !lu.texte) return erreur("Impossible de lire cette page : " + (lu.error || "contenu vide"), 400);
      const titre = (String(p.titre ?? "").trim() || String(lu.titre || "") || "Page web").slice(0, 140);
      const contenu = `${lu.titre ? lu.titre + "\n\n" : ""}${lu.texte}`.slice(0, 9000);
      const { data: coll, error: cErr } = await admin.from("knowledge_collections").insert({ client_id: clientId, nom: "Source — " + titre.slice(0, 100), description: "Page web importée" }).select("id").single();
      if (cErr) return erreur("Création de la collection impossible.", 500);
      const { error: sErr } = await admin.from("client_sources").insert({ client_id: clientId, type: "url", nom: titre, url: lien, taille: contenu.length, statut: "indexe", collection_id: coll.id });
      if (sErr) { await admin.from("knowledge_collections").delete().eq("id", coll.id); return erreur("Enregistrement de la source impossible.", 500); }
      const { error: kErr } = await admin.from("agence_knowledge").insert({ tenant_id: clientId, collection_id: coll.id, titre, contenu, source: "site_web", tags: ["mon-espace"] });
      if (kErr) { console.error("app-api source_add_url knowledge:", kErr.message); return erreur("Indexation impossible.", 500); }
      await audit("source_add_url", coll.id, { url: lien, titre, taille: contenu.length });
      return json({ success: true, message: "Page web importée dans votre base de connaissances." });
    }

    if (action === "source_delete") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const id = String(p.id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Source introuvable.", 400);
      const { data: src } = await admin.from("client_sources").select("id,client_id,collection_id,nom").eq("id", id).maybeSingle();
      if (!src || src.client_id !== clientId) return erreur("Source introuvable.", 404);
      if (src.collection_id) {
        await admin.from("agence_knowledge").delete().eq("tenant_id", clientId).eq("collection_id", src.collection_id);
        await admin.from("client_sources").delete().eq("id", id).eq("client_id", clientId);
        await admin.from("knowledge_collections").delete().eq("id", src.collection_id).eq("client_id", clientId);
      } else {
        await admin.from("client_sources").delete().eq("id", id).eq("client_id", clientId);
      }
      await audit("source_delete", id, { nom: src.nom });
      return json({ success: true, message: "Source supprimée." });
    }

    if (action === "team_list") {
      const { data: mems } = await admin.from("members").select("id,user_id,role,statut,invited_email,created_at").eq("client_id", clientId).order("created_at", { ascending: true });
      const ids = (mems || []).map((m: any) => m.user_id).filter(Boolean);
      let profs: any[] = [];
      if (ids.length) { const { data } = await admin.from("profiles").select("id,email,prenom").in("id", ids); profs = data || []; }
      const pmap = new Map(profs.map((x: any) => [x.id, x]));
      return json({ success: true, members: (mems || []).map((m: any) => ({ ...m, email: pmap.get(m.user_id)?.email || m.invited_email || "", prenom: pmap.get(m.user_id)?.prenom || "", is_me: m.user_id === user.id })) });
    }

    if (action === "team_invite") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const email = String(p.email ?? "").trim().toLowerCase().slice(0, 160);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("E-mail invalide.", 400);
      const { data: ex } = await admin.from("members").select("id,client_id,statut").ilike("invited_email", email).maybeSingle();
      if (ex && ex.client_id === clientId) return erreur("Cette personne est déjà membre ou invitée de votre espace.", 409);
      let u = await trouverAuthUser(admin, email);
      if (u) {
        const { data: deja } = await admin.from("members").select("id").eq("client_id", clientId).eq("user_id", u.id).maybeSingle();
        if (deja) return erreur("Cette personne est déjà membre de votre espace.", 409);
      }
      if (!u) {
        const { data: cree, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
        if (error || !cree?.user) {
          u = await trouverAuthUser(admin, email);
          if (!u) { console.error("team_invite createUser:", error?.message); return erreur("Création de l’utilisateur impossible.", 500); }
        } else u = cree.user;
      }
      const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: BASE + "/app" } });
      const actionLink = (linkData as any)?.properties?.action_link || "";
      if (linkErr && !actionLink) { console.error("team_invite generateLink:", linkErr.message); }
      const { data: inv, error: invErr } = await admin.from("members").insert({ client_id: clientId, user_id: u.id, role: "membre", statut: "invite", invited_email: email }).select("id").single();
      if (invErr) { console.error("team_invite insert:", invErr.message); return erreur("Invitation impossible (membre déjà existant ?).", 409); }
      let envoi = { ok: false, error: "lien non généré" } as { ok: boolean; error?: string };
      if (actionLink) {
        envoi = await envoyerEmail(email, "Invitation à votre espace Studio Agence", `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><strong>Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e">Vous êtes invité·e sur ${esc(tenant.nom_entreprise || "votre espace")}</h2><p>${esc(user.email || "")} vous invite à rejoindre l’espace client Studio Agence.</p><p><a href="${esc(actionLink)}" style="display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:bold">Rejoindre l’espace →</a></p><p style="font-size:11px;color:#7c8794">Lien à usage unique, valable peu de temps. Si vous n’êtes pas concerné·e, ignorez cet e-mail.</p></div></div>`);
      }
      await audit("team_invite", inv.id, { email, email_ok: envoi.ok });
      return json({ success: true, invited: email, email_sent: envoi.ok, email_error: envoi.ok ? null : envoi.error, link: envoi.ok ? undefined : (actionLink || undefined), message: envoi.ok ? "Invitation envoyée par e-mail." : "Membre invité. L’e-mail n’a pas pu partir — transmettez le lien manuellement." });
    }

    if (action === "team_update_role") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const id = String(p.id ?? ""); const newRole = String(p.role ?? "");
      if (!ROLES.includes(newRole)) return erreur("Rôle invalide.", 400);
      const { data: cible } = await admin.from("members").select("id,client_id,user_id,role,statut").eq("id", id).maybeSingle();
      if (!cible || cible.client_id !== clientId) return erreur("Membre introuvable.", 404);
      if ((cible.role === "owner" || newRole === "owner") && !estOwner) return erreur("Seul le propriétaire peut gérer le rôle propriétaire.", 403);
      if (cible.role === "owner" && newRole !== "owner") {
        const { count } = await admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("role", "owner").eq("statut", "actif");
        if ((count || 0) <= 1) return erreur("Impossible de retirer le dernier propriétaire.", 400);
      }
      await admin.from("members").update({ role: newRole }).eq("id", id).eq("client_id", clientId);
      await audit("team_role_update", id, { role: newRole, email: null });
      return json({ success: true, message: "Rôle mis à jour." });
    }

    if (action === "team_remove") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const id = String(p.id ?? "");
      const { data: cible } = await admin.from("members").select("id,client_id,user_id,role,statut").eq("id", id).maybeSingle();
      if (!cible || cible.client_id !== clientId) return erreur("Membre introuvable.", 404);
      if (cible.role === "owner") {
        if (!estOwner) return erreur("Seul le propriétaire peut retirer un propriétaire.", 403);
        const { count } = await admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("role", "owner").eq("statut", "actif");
        if ((count || 0) <= 1) return erreur("Impossible de retirer le dernier propriétaire.", 400);
      }
      await admin.from("members").delete().eq("id", id).eq("client_id", clientId);
      await audit("team_remove", id, { role: cible.role });
      return json({ success: true, message: "Membre retiré de l’espace." });
    }

    if (action === "tickets_list") {
      const { data, error } = await admin.from("tickets").select("id,sujet,message,statut,priorite,created_at,updated_at,user_id").eq("client_id", clientId).order("created_at", { ascending: false }).limit(100);
      if (error) return erreur("Lecture des tickets impossible.", 500);
      const ids = (data || []).map((x: any) => x.id);
      let replies: any[] = [];
      if (ids.length) { const { data: r } = await admin.from("ticket_replies").select("id,ticket_id,auteur,message,created_at,user_id").in("ticket_id", ids).order("created_at", { ascending: true }); replies = r || []; }
      return json({ success: true, tickets: (data || []).map((x: any) => ({ ...x, replies: replies.filter((r: any) => r.ticket_id === x.id) })) });
    }

    if (action === "ticket_reply") {
      const ticketId = String(p.ticket_id ?? "").trim();
      const message = String(p.message ?? "").trim().slice(0, 3000);
      if (!/^[0-9a-f-]{36}$/i.test(ticketId)) return erreur("Ticket introuvable.", 400);
      if (message.length < 2) return erreur("Écrivez un message.", 400);
      const { data: ticket } = await admin.from("tickets").select("id,client_id,sujet,statut,user_id").eq("id", ticketId).maybeSingle();
      if (!ticket || ticket.client_id !== clientId) return erreur("Ticket introuvable.", 404);
      const { data: reply, error } = await admin.from("ticket_replies").insert({ ticket_id: ticketId, client_id: clientId, user_id: user.id, auteur: "client", message }).select("id,ticket_id,auteur,message,created_at,user_id").single();
      if (error) { console.error("app-api ticket_reply:", error.message); return erreur("Envoi de la réponse impossible.", 500); }
      if (ticket.statut === "ferme") await admin.from("tickets").update({ statut: "en_cours", updated_at: new Date().toISOString() }).eq("id", ticketId);
      else await admin.from("tickets").update({ updated_at: new Date().toISOString() }).eq("id", ticketId);
      await admin.from("telegram_outbox").upsert({ kind: "ticket_reply_admin", payload: { ticket_id: ticketId, sujet: ticket.sujet, entreprise: tenant.nom_entreprise, email: user.email, message: message.slice(0, 300) }, dedupe_key: "ticket_reply:" + reply.id }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id").maybeSingle();
      const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
      if (cronKey) { try { await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(10_000) }); } catch (_) {} }
      await audit("ticket_reply_client", ticketId, {});
      return json({ success: true, reply, message: "Réponse envoyée à l’équipe." });
    }

    if (action === "ticket_create") {
      const sujet = String(p.sujet ?? "").trim().slice(0, 140);
      const message = String(p.message ?? "").trim().slice(0, 3000);
      const priorite = ["basse", "normale", "haute"].includes(String(p.priorite)) ? String(p.priorite) : "normale";
      if (sujet.length < 3) return erreur("Indiquez un sujet.", 400);
      if (message.length < 10) return erreur("Décrivez votre demande (10 caractères minimum).", 400);
      const { data, error } = await admin.from("tickets").insert({ client_id: clientId, user_id: user.id, sujet, message, priorite, statut: "ouvert" }).select("id,sujet,statut,priorite,created_at").single();
      if (error) { console.error("app-api ticket_create:", error.message); return erreur("Création du ticket impossible.", 500); }
      await audit("ticket_create", data.id, { sujet });
      return json({ success: true, ticket: data, message: "Ticket envoyé — l’équipe vous répond sous 24h ouvrées." });
    }

    if (action === "billing") {
      const [subR, keyCount, endCount, usageR] = await Promise.all([
        admin.from("subscriptions").select("plan_id,billing,montant,devise,provider,status,starts_at,expires_at,paid_at,payment_ref,created_at").eq("tenant_id", clientId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("client_api_keys").select("id", { count: "exact", head: true }).eq("client_id", clientId),
        admin.from("client_ai_endpoints").select("id", { count: "exact", head: true }).eq("client_id", clientId),
        admin.from("agence_usage").select("type,quantite").eq("tenant_id", clientId).limit(5000),
      ]);
      const usage: Record<string, number> = {};
      for (const u of (usageR.data || [])) usage[String(u.type)] = (usage[String(u.type)] || 0) + Number(u.quantite || 0);
      return json({ success: true, billing: {
        subscription: subR.data || null, plan: tenant.plan || null, statut_client: tenant.statut || null,
        byok: { api_keys: keyCount.count || 0, ai_endpoints: endCount.count || 0 },
        usage,
      } });
    }

    if (action === "billing_checkout") {
      if (!estOwner) return erreur("Seul le propriétaire peut gérer l’abonnement.", 403);
      const plan = String(p.plan ?? "starter").toLowerCase();
      const billing = String(p.billing ?? "mensuel") === "annuel" ? "annuel" : "mensuel";
      if (!["starter", "business", "scale"].includes(plan)) return erreur("Offre invalide.", 400);
      const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
      const cr = await fetch(`${base}/functions/v1/agence-checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: clientId, email: tenant.email || user.email || "", nom: tenant.nom_entreprise || "", plan_code: plan, billing, pays_code: tenant.pays || "MA" }),
        signal: AbortSignal.timeout(30_000),
      });
      const cj = await cr.json().catch(() => ({}));
      if (!cr.ok || !cj.success) return erreur(String(cj.error || "Paiement indisponible pour le moment."), 400);
      await audit("billing_checkout", null, { plan, billing, provider: cj.provider || null, admin: !!cj.admin });
      return json({ success: true, checkout_url: cj.checkout_url || null, admin: !!cj.admin, provider: cj.provider || null, montant: cj.montant ?? null, devise: cj.devise || null, billing, plan_code: plan, subscription_id: cj.subscription_id || null, message: cj.admin ? "Accès administrateur activé." : "Redirection vers le paiement sécurisé…" });
    }

    if (action === "settings_update") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const patchTenant: Record<string, any> = {};
      if (p.nom_entreprise !== undefined) { const v = String(p.nom_entreprise).trim().slice(0, 120); if (v.length < 2) return erreur("Nom d’entreprise invalide.", 400); patchTenant.nom_entreprise = v; }
      if (p.telephone !== undefined) patchTenant.telephone = String(p.telephone).trim().slice(0, 40);
      if (p.ville !== undefined) patchTenant.ville = String(p.ville).trim().slice(0, 90);
      if (p.secteur !== undefined) patchTenant.secteur = String(p.secteur).trim().slice(0, 80);
      if (p.site_web !== undefined) { const v = String(p.site_web).trim().slice(0, 240); if (v && !/^https?:\/\/[^\s]+$/i.test(v)) return erreur("Site web invalide.", 400); patchTenant.site_web = v; }
      if (Object.keys(patchTenant).length) { patchTenant.updated_at = new Date().toISOString(); const { error } = await admin.from("agence_tenants").update(patchTenant).eq("id", clientId); if (error) return erreur("Mise à jour impossible.", 500); }
      let prenom: string | undefined;
      if (p.prenom !== undefined) {
        prenom = String(p.prenom).trim().slice(0, 80);
        await admin.from("profiles").upsert({ id: user.id, email: user.email || "", prenom }, { onConflict: "id" });
      }
      await audit("settings_update", clientId, { champs: Object.keys(patchTenant), prenom: prenom !== undefined });
      return json({ success: true, message: "Paramètres enregistrés." });
    }

    if (action === "audit_list") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const { data, error } = await admin.from("audit_log").select("id,action,cible,details,created_at,user_id").eq("client_id", clientId).order("created_at", { ascending: false }).limit(150);
      if (error) return erreur("Lecture du journal impossible.", 500);
      return json({ success: true, audit: data || [] });
    }

    if (action === "leads_export") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const { data: rows, error } = await admin.from("agence_leads").select("nom,email,telephone,entreprise,besoin,statut,source,score,created_at").eq("tenant_id", clientId).order("created_at", { ascending: false }).limit(5000);
      if (error) return erreur("Lecture des leads impossible.", 500);
      const escCsv = (v: any) => `"${String(v ?? "").replace(/"/g, '""').replace(/[\r\n]+/g, " ").slice(0, 2000)}"`;
      const lignes = ["Nom;Email;Téléphone;Entreprise;Besoin;Statut;Source;Score;Date"];
      for (const l of (rows || [])) lignes.push([l.nom, l.email, l.telephone, l.entreprise, l.besoin, l.statut, l.source, l.score, l.created_at].map(escCsv).join(";"));
      const csv = "\uFEFF" + lignes.join("\r\n");
      await audit("export_leads", null, { nombre: (rows || []).length });
      return json({ success: true, count: (rows || []).length, filename: `leads-studio-agence-${new Date().toISOString().slice(0, 10)}.csv`, csv });
    }

    if (action === "export") {
      if (!estAdmin) return erreur("Réservé au propriétaire ou administrateur.", 403);
      const [profileR, agentsR, configsR, knowledgeR, sourcesR, membersR, ticketsR, leadsR, convR, subR, keysR, endpointsR, auditR] = await Promise.all([
        admin.from("client_profiles").select("*").eq("client_id", clientId).maybeSingle(),
        admin.from("agence_agents").select("agent_key,nom,statut,config").eq("tenant_id", clientId),
        admin.from("agent_configs").select("agent,config,updated_at").eq("client_id", clientId),
        admin.from("agence_knowledge").select("titre,contenu,source,created_at,collection_id").eq("tenant_id", clientId),
        admin.from("client_sources").select("type,nom,url,taille,statut,created_at").eq("client_id", clientId),
        admin.from("members").select("role,statut,invited_email,created_at").eq("client_id", clientId),
        admin.from("tickets").select("sujet,message,statut,priorite,created_at").eq("client_id", clientId),
        admin.from("agence_leads").select("nom,email,telephone,entreprise,besoin,statut,source,created_at").eq("tenant_id", clientId),
        admin.from("agence_conversations").select("canal,contact_nom,statut,resume,last_message_at,created_at").eq("tenant_id", clientId).limit(500),
        admin.from("subscriptions").select("plan_id,billing,montant,devise,provider,status,starts_at,expires_at").eq("tenant_id", clientId),
        admin.from("client_api_keys").select("provider,label,key_hint,statut,last_tested_at").eq("client_id", clientId),
        admin.from("client_ai_endpoints").select("nom,format,base_url,modele,cle_indice,statut,est_defaut").eq("client_id", clientId),
        admin.from("audit_log").select("action,cible,details,created_at").eq("client_id", clientId).order("created_at", { ascending: false }).limit(500),
      ]);
      const pack = {
        exported_at: new Date().toISOString(), espace: { nom_entreprise: tenant.nom_entreprise, slug: tenant.slug, email: tenant.email, telephone: tenant.telephone, ville: tenant.ville, secteur: tenant.secteur, site_web: tenant.site_web, plan: tenant.plan, statut: tenant.statut, created_at: tenant.created_at },
        utilisateur: { email: user.email, role }, onboarding: profileR.data || null, agents: agentsR.data || [], agent_configs: configsR.data || [],
        connaissances: knowledgeR.data || [], sources: sourcesR.data || [], membres: membersR.data || [], tickets: ticketsR.data || [], leads: leadsR.data || [],
        conversations: convR.data || [], abonnements: subR.data || [], cles_byok: keysR.data || [], modeles_ia: endpointsR.data || [], journal_audit: auditR.data || [],
      };
      const contenu = JSON.stringify(pack, null, 2);
      const chemin = `exports/${clientId}/export-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      const { error: upErr } = await admin.storage.from("exports").upload(chemin, new Blob([contenu], { type: "application/json" }), { contentType: "application/json", upsert: true });
      if (upErr) { console.error("app-api export upload:", upErr.message); return erreur("Export impossible.", 500); }
      const { data: exp } = await admin.from("data_exports").insert({ client_id: clientId, statut: "pret", fichier_path: chemin }).select("id").single();
      const { data: signed } = await admin.storage.from("exports").createSignedUrl(chemin, 3600);
      await audit("export_donnees", exp?.id || chemin, { taille: contenu.length });
      return json({ success: true, url: signed?.signedUrl || null, filename: `export-studio-agence-${new Date().toISOString().slice(0, 10)}.json`, message: "Export prêt (lien valable 1 heure)." });
    }

    if (action === "deletion_request") {
      if (!estOwner) return erreur("Seul le propriétaire peut demander la suppression de l’espace.", 403);
      const { data: existante } = await admin.from("deletion_requests").select("id,statut,created_at").eq("client_id", clientId).eq("statut", "en_attente").maybeSingle();
      if (existante) return json({ success: true, request: existante, message: "Une demande de suppression est déjà en attente de traitement." });
      const { data, error } = await admin.from("deletion_requests").insert({ client_id: clientId, demande_par: user.id, statut: "en_attente" }).select("id,statut,created_at").single();
      if (error) return erreur("Demande impossible.", 500);
      await admin.from("telegram_outbox").upsert({ kind: "deletion_request", payload: { client_id: clientId, entreprise: tenant.nom_entreprise, email: user.email, request_id: data.id }, dedupe_key: "deletion:" + data.id }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id").maybeSingle();
      const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
      if (cronKey) { try { await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(10_000) }); } catch (_) {} }
      await audit("demande_suppression", data.id, {});
      return json({ success: true, request: data, message: "Demande enregistrée. L’équipe vous contacte pour confirmer et traiter la suppression." });
    }

    return erreur("Action inconnue.", 400);
  } catch (e) {
    console.error("app-api:", e);
    return erreur("Erreur interne de l’espace client.", 500);
  }
});

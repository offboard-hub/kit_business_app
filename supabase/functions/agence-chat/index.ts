// ============================================================================
//  agence-chat — agent IA multi-tenant du Studio Agence (web / démo / n8n)
//  Webhook n8n -> cette fonction : contexte tenant + RAG simple + DeepSeek/Gemini.
//
//  • Forfaits : lit `pricing_plans` (Starter / Business / Scale, mensuel ou
//    annuel −20 %). Les agents Instagram/WhatsApp sont HORS forfaits (liste
//    d'attente VIP gratuite, validation Meta en cours).
//  • Abonnement expiré : si le tenant a un abonnement non-admin expiré (et
//    aucun abonnement actif), on répond un message doux de renouvellement
//    sans supprimer aucune donnée. Admin et tenants sans abonnement
//    (essai / démo) restent autorisés.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { appelDeepSeek, appelGemini } from "../_shared/ia.ts";
import { lireClesClient, lireEndpointsIA, appelEndpointIA } from "../_shared/byok.ts";
import { SITE_URL } from "../_shared/config.ts";
import { ADMIN_EMAIL } from "../_shared/agence-subscriptions.ts";

interface Corps {
  tenant_slug?: string;
  tenant_id?: string;
  tenant_key?: string;
  agent_key?: string;
  message?: string;
  session_id?: string;
  canal?: string;
  contact_nom?: string;
}

interface TenantChat {
  id: string;
  nom_entreprise: string;
  plan: string;
  slug: string | null;
  email: string | null;
  user_id: string | null;
}

interface SubscriptionChat {
  id: string;
  status: string;
  provider: string | null;
  expires_at: string | null;
  plan_id?: string | null;
  billing?: string | null;
}

interface ForfaitChat {
  code: string;
  nom: string;
  prix_mad: number;
  prix_fcfa: number;
  prix_eur: number;
  prix_usd: number;
  remise_annuelle_pct: number | null;
  nb_agents: number;
  messages_inclus: number;
  emails_inclus: number;
  features: string[] | null;
}

const SELECT_TENANT = "id,nom_entreprise,plan,slug,email,user_id";

function secours(question: string): string {
  const q = question.toLowerCase();
  if (/prix|tarif|co[uû]t|pack|combien|forfait/.test(q)) {
    return "Nos forfaits Studio Agence : **Starter 390 MAD/mois** (1 agent, 1 500 messages/mois), **Business 890 MAD/mois** (3 agents, 5 000 messages + 1 000 e-mails/mois) et **Scale 1 790 MAD/mois** (3 agents multi-sites, 20 000 messages + 5 000 e-mails/mois). En FCFA : 25 000 / 55 000 / 115 000 par mois ; en EUR/USD : 39 / 89 / 179. L'annuel offre −20 % (soit 312 / 712 / 1 432 MAD/mois). Les agents Meta ne sont pas inclus dans les forfaits : ils arrivent bientôt, sur liste d'attente VIP gratuite. Dites-moi votre activité et je vous oriente — ou configurez votre espace sur /studio-agence.";
  }
  if (/whatsapp|instagram|tiktok|meta|site|chatbot|t[eé]l[eé]gram|agent/.test(q)) {
    return "Aujourd'hui, 3 agents sont ouverts : **Chatbot site web**, **Cerveau d'entreprise (RAG web/Telegram)** et **Prospection B2B (e-mail)**. Les agents Instagram et WhatsApp sont hors forfaits : ils seront disponibles après validation Meta, sur liste d'attente VIP gratuite. Quel canal voulez-vous ouvrir en premier ?";
  }
  return "Je suis Awa, l'assistante du **Studio Agence** d'e-booklive. Je vous aide à choisir votre agent IA (chatbot site, cerveau d'entreprise RAG, prospection B2B), à comprendre les forfaits Starter / Business / Scale et à préparer votre déploiement. Posez-moi votre question — ou configurez votre agent sur /studio-agence.";
}

/** Contexte des forfaits (prix mensuels et totaux annuels −20 %). */
function contexteForfaits(plans: ForfaitChat[]): string {
  return plans.map((p) => {
    const remise = Math.min(100, Math.max(0, Number(p.remise_annuelle_pct ?? 20)));
    const annuel = (prix: number, entier: boolean): number => {
      const total = Number(prix) * 12 * (1 - remise / 100);
      return entier ? Math.round(total) : Math.round(total * 100) / 100;
    };
    const features = (p.features ?? []).join(" ; ");
    const emails = Number(p.emails_inclus) > 0 ? ` + ${p.emails_inclus} e-mails/mois` : "";
    return `- ${p.nom} : ${p.prix_mad} MAD/mois (${p.prix_fcfa} FCFA/mois, ${p.prix_eur} EUR/mois, ${p.prix_usd} USD/mois) — ${p.nb_agents} agent(s), ${p.messages_inclus} messages/mois${emails}. Annuel −${remise} % : ${annuel(p.prix_mad, true)} MAD/an (${annuel(p.prix_fcfa, true)} FCFA/an, ${annuel(p.prix_eur, false)} EUR/an, ${annuel(p.prix_usd, false)} USD/an). Inclus : ${features}`;
  }).join("\n");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as Corps;
    const message = String(corps.message ?? "").trim().slice(0, 1500);
    if (message.length < 1) return erreur("Message vide.");
    const canal = ["web", "whatsapp", "instagram", "telegram", "email", "demo"].includes(String(corps.canal))
      ? String(corps.canal)
      : "web";
    const sessionId = String(corps.session_id ?? "").trim().slice(0, 120) || null;
    const admin = adminClient();

    let tenant: TenantChat | null = null;
    if (corps.tenant_id) {
      const { data } = await admin.from("agence_tenants").select(SELECT_TENANT).eq("id", String(corps.tenant_id)).maybeSingle();
      tenant = data as TenantChat | null;
    }
    if (!tenant && corps.tenant_key) {
      const { data } = await admin.from("agence_tenants").select(SELECT_TENANT).eq("widget_key", String(corps.tenant_key)).maybeSingle();
      tenant = data as TenantChat | null;
    }
    if (!tenant) {
      const slug = String(corps.tenant_slug ?? "studio-agence").trim() || "studio-agence";
      const { data } = await admin.from("agence_tenants").select(SELECT_TENANT).eq("slug", slug).maybeSingle();
      tenant = data as TenantChat | null;
    }
    if (!tenant) return erreur("Espace Studio Agence introuvable.", 404);

    // ------------------------------------------------------------------
    //  CONTRÔLE ABONNEMENT EXPIRÉ (avant tout agent / stockage de message)
    //  Autorisés : admin, tenants sans abonnement (essai/démo), abonnement
    //  actif non expiré, ou abonnement en attente/failed (essai en cours).
    // ------------------------------------------------------------------
    const { data: subsBrutes } = await admin
      .from("subscriptions")
      .select("id,status,provider,expires_at,plan_id,billing")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false });
    const subs = (subsBrutes ?? []) as SubscriptionChat[];
    const maintenant = Date.now();
    const nonAdmin = subs.filter((s) => s.provider !== "admin");
    const aActif = nonAdmin.some((s) =>
      s.status === "active" && !!s.expires_at && new Date(s.expires_at).getTime() > maintenant
    );
    const expiree = nonAdmin.find((s) =>
      s.status === "expired" || (!!s.expires_at && new Date(s.expires_at).getTime() <= maintenant)
    ) ?? null;

    let adminExempt = String(tenant.email ?? "").trim().toLowerCase() === ADMIN_EMAIL ||
      subs.some((s) => s.provider === "admin");
    if (!adminExempt && tenant.user_id) {
      const { data: profil } = await admin
        .from("profiles")
        .select("is_admin")
        .eq("id", tenant.user_id)
        .maybeSingle();
      if (profil?.is_admin === true) adminExempt = true;
    }

    if (!adminExempt && !aActif && expiree) {
      const lien = `${SITE_URL}/studio-agence/?renouveler=${encodeURIComponent(expiree.id)}`;
      return json({
        success: true,
        reply: "Votre abonnement Studio Agence a expiré. Renouvelez-le sur /studio-agence pour réactiver vos agents — vos données (base de connaissances, leads, conversations) sont conservées.",
        moteur: "abonnement",
        abonnement_expire: true,
        renouveler_url: lien,
        tenant: tenant.nom_entreprise,
        conversation_id: null,
      });
    }

    const { data: catalogue } = await admin.from("agence_catalog").select("agent_key,nom,promesse,description,canal").eq("is_active", true).order("ordre");
    const activeKeys = new Set((catalogue ?? []).map((a) => a.agent_key));
    const { data: agents } = await admin
      .from("agence_agents")
      .select("id,agent_key,nom,statut")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: true });
    // Phase 2 (Instagram/WhatsApp) masquée : seuls les agents is_active=true répondent.
    const actifs = (agents ?? []).filter((a) => a.statut === "actif" && activeKeys.has(a.agent_key));
    const agent = actifs.find((a) => a.agent_key === (corps.agent_key ?? "chatbot_site")) ?? actifs[0] ?? null;
    if (!agent) return json({ success: true, reply: secours(message), moteur: "secours", conversation_id: null });
    const { data: plans } = await admin
      .from("pricing_plans")
      .select("code,nom,prix_mad,prix_fcfa,prix_eur,prix_usd,remise_annuelle_pct,nb_agents,messages_inclus,emails_inclus,features")
      .eq("actif", true)
      .order("ordre");
    const { data: knowledge } = await admin.from("agence_knowledge").select("titre,contenu").eq("tenant_id", tenant.id).limit(12);
    const { data: historique } = await admin
      .from("agence_messages")
      .select("role,contenu,created_at")
      .eq("tenant_id", tenant.id)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(6);
    void historique;

    let conversationId: string | null = null;
    if (sessionId) {
      const { data: conv } = await admin
        .from("agence_conversations")
        .select("id")
        .eq("tenant_id", tenant.id)
        .eq("canal", canal)
        .eq("external_id", sessionId)
        .maybeSingle();
      if (conv?.id) {
        conversationId = String(conv.id);
      } else {
        const { data: cree } = await admin
          .from("agence_conversations")
          .insert({ tenant_id: tenant.id, agent_id: agent.id, canal, external_id: sessionId, contact_nom: corps.contact_nom ?? null, statut: "ouverte" })
          .select("id")
          .single();
        conversationId = cree?.id ? String(cree.id) : null;
      }
    }
    if (conversationId) {
      await admin.from("agence_messages").insert({ conversation_id: conversationId, tenant_id: tenant.id, role: "user", contenu: message });
      await admin.from("agence_conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conversationId);
    }

    const contexteAgents = (catalogue ?? []).map((a) => `- ${a.nom} (${a.canal}) : ${a.promesse} ${a.description}`).join("\n");
    const contextePlans = contexteForfaits((plans ?? []) as ForfaitChat[]);
    const contexteSavoir = (knowledge ?? []).map((k) => `### ${k.titre}\n${k.contenu}`).join("\n\n");
    const systeme = `Tu es Awa, l'assistante commerciale et support du Studio Agence d'e-booklive (agence d'agents IA et d'automatisation au Maroc et à l'international).
Tu réponds en français (ou en darija si le client écrit en darija), de façon chaleureuse, brève et concrète.
Tu ne prétends jamais qu'un agent est déjà actif pour le client : le déploiement est fait par l'équipe après configuration.
Tu ne donnes pas de prix hors packs ; pour un devis sur mesure, demande le besoin et invite à /studio-agence#configurer ou WhatsApp +212 691 601 509.
Tu ne promets pas de connexion à un compte sans autorisation du client ; les clés restent chez le client (BYOK).
Si on te demande de l'aide pour un problème technique, demande le nom de l'entreprise, le canal concerné et une capture/description, puis propose un rappel humain.

FORFAITS (tarifs de lancement, hors frais fournisseurs ; mensuel ou annuel −20 %) :
${contextePlans || "- Starter 390 MAD/mois (1 agent, 1 500 messages/mois) ; Business 890 MAD/mois (3 agents, 5 000 messages + 1 000 e-mails/mois) ; Scale 1 790 MAD/mois (3 agents multi-sites, 20 000 messages + 5 000 e-mails/mois)."}

RÈGLES FORFAITS : seuls les forfaits Starter, Business et Scale existent. Les agents Instagram et WhatsApp ne sont PAS inclus dans les forfaits : ils seront proposés plus tard, après validation Meta, via une liste d'attente VIP gratuite (ne les présente jamais comme inclus ou disponibles immédiatement). Les agents ouverts aujourd'hui sont le Chatbot site web, le Cerveau d'entreprise (RAG web/Telegram) et la Prospection B2B (e-mail).

CATALOGUE DES AGENTS OUVERTS :
${contexteAgents || "- Chatbot site web ; Cerveau d'entreprise (RAG web/Telegram) ; Prospection B2B (e-mail)."}

${contexteSavoir ? "BASE DE CONNAISSANCES DU CLIENT :\n" + contexteSavoir : ""}

Client : ${tenant.nom_entreprise}. Agent : ${agent.nom}. Canal : ${canal}.
Réponds uniquement par le message à envoyer au client, sans préambule technique.`;

    // BYOK : si le client a fourni ses propres clés valides, elles sont utilisées automatiquement.
    const clesByok = await lireClesClient(admin, String(tenant.id));
    const byokDeep = !!clesByok.deepseek;
    const byokGem = !!clesByok.gemini;
    // BYOK universel : si le client a un endpoint IA personnalisé valide (OpenAI-compatible/Anthropic), il est prioritaire.
    const endpointsByok = await lireEndpointsIA(admin, String(tenant.id));
    const epByok = endpointsByok[0] || null;
    let byokCustom = false;
    let reply = "";
    let moteur = "deepseek";
    if (epByok) {
      try {
        reply = (await appelEndpointIA(epByok, systeme, `Question du client : ${message}`, 500)).trim();
        moteur = "custom:" + epByok.nom; byokCustom = true;
      } catch (e) { console.error("agence-chat custom:", e); }
    }
    if (!reply) try {
      reply = (await appelDeepSeek(`${systeme}\n\nQuestion du client : ${message}`, { maxTokens: 500, temperature: 0.65, cle: clesByok.deepseek })).trim();
    } catch (e) {
      console.error("agence-chat DeepSeek :", e);
      try {
        reply = (await appelGemini(`${systeme}\n\nQuestion du client : ${message}`, { maxTokens: 500, temperature: 0.65, modele: "gemini-3.5-flash", cle: clesByok.gemini })).trim();
        moteur = "gemini";
      } catch (e2) {
        console.error("agence-chat Gemini :", e2);
        reply = secours(message);
        moteur = "secours";
      }
    }
    if (!reply) { reply = secours(message); moteur = "secours"; }

    if (conversationId) {
      await admin.from("agence_messages").insert({ conversation_id: conversationId, tenant_id: tenant.id, role: "assistant", contenu: reply.slice(0, 4000) });
    }
    await admin.from("agence_usage").insert({ tenant_id: tenant.id, agent_id: agent.id, type: "message", quantite: 1, metadata: { canal, moteur, byok: byokCustom || (moteur === "deepseek" ? byokDeep : (moteur === "gemini" ? byokGem : false)) } });

    return json({ success: true, reply, moteur, agent: agent.agent_key, agent_nom: agent.nom, conversation_id: conversationId, tenant: tenant.nom_entreprise });
  } catch (e) {
    console.error("agence-chat :", e);
    return erreur("Agent momentanément indisponible. Réessayez ou écrivez sur WhatsApp.", 500);
  }
});

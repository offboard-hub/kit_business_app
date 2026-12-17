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
    return "Les tarifs à jour sont affichés sur /studio-agence : section **Niveaux & options** (Essentiel, options Connecté, Sur mesure en liste d'attente, et prix réduits BYOK) et section **Forfaits** (Starter / Business / Scale, mensuel ou annuel −20 %). Je ne préfère pas vous donner un chiffre de mémoire : dites-moi votre activité et je vous oriente vers le niveau adapté — ou demandez une démo sur /studio-agence#configurer.";
  }
  if (/whatsapp|instagram|tiktok|meta|site|chatbot|t[eé]l[eé]gram|agent/.test(q)) {
    return "Aujourd'hui, 3 agents sont ouverts : **Chatbot site web**, **Prospection B2B (e-mail)** et **Cerveau d'entreprise (RAG web/Telegram)**. Chacun a un niveau Essentiel, des options Connecté et une offre Sur mesure en liste d'attente ; BYOK possible avec vos propres clés. Instagram et WhatsApp sont sur liste d'attente VIP (validation Meta en cours, sans date promise), hors forfaits. Quel canal voulez-vous ouvrir en premier ?";
  }
  return "Je suis Awa, l'assistante du **Studio Agence** d'e-booklive. Je vous aide à choisir votre agent IA (chatbot site, prospection B2B, cerveau d'entreprise RAG), à comprendre les niveaux Essentiel / Connecté / Sur mesure, les forfaits Starter / Business / Scale et l'option BYOK, puis à préparer votre déploiement. Posez-moi votre question — ou demandez une démo sur /studio-agence#configurer.";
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

    const { data: configsRows } = await admin.from("agent_configs").select("agent,config").eq("client_id", tenant.id);
    const cfgAgent = ((configsRows || []) as Array<{ agent: string; config: Record<string, any> }>).find((c) => c.agent === agent.agent_key)?.config || {};
    const contexteConfig = [cfgAgent.objectif ? `Objectif : ${cfgAgent.objectif}` : "", cfgAgent.ton ? `Ton : ${cfgAgent.ton}` : "", cfgAgent.instructions ? `Instructions : ${cfgAgent.instructions}` : ""].filter(Boolean).join("\n");
    const contexteAgents = (catalogue ?? []).map((a) => `- ${a.nom} (${a.canal}) : ${a.promesse} ${a.description}`).join("\n");
    const contextePlans = contexteForfaits((plans ?? []) as ForfaitChat[]);
    const contexteSavoir = (knowledge ?? []).map((k) => `### ${k.titre}\n${k.contenu}`).join("\n\n");
    const systeme = `Tu es Awa, l'assistante commerciale et support du Studio Agence d'e-booklive (agence d'agents IA et d'automatisation au Maroc et à l'international).
Tu réponds en français (ou en darija si le client écrit en darija), de façon chaleureuse, brève et concrète.
Tu ne prétends jamais qu'un agent est déjà actif pour le client : le déploiement est fait par l'équipe après configuration.
Tu ne donnes pas de prix hors packs ; pour un devis sur mesure, demande le besoin et invite à /studio-agence#configurer ou WhatsApp +212 691 601 509.
Tu ne promets pas de connexion à un compte sans autorisation du client. Par défaut, les agents utilisent les clés de la plateforme ; en option BYOK, le client fournit ses propres clés via /app (testées et chiffrées). Ne demande jamais une clé API dans le chat et n'affiche jamais de clé.
Si on te demande de l'aide pour un problème technique, demande le nom de l'entreprise, le canal concerné et une capture/description, puis propose un rappel humain.

FORFAITS (tarifs de lancement, hors frais fournisseurs ; mensuel ou annuel −20 %) :
${contextePlans || "- Starter 390 MAD/mois (1 agent, 1 500 messages/mois) ; Business 890 MAD/mois (3 agents, 5 000 messages + 1 000 e-mails/mois) ; Scale 1 790 MAD/mois (3 agents multi-sites, 20 000 messages + 5 000 e-mails/mois)."}

RÈGLES OFFRES (à respecter strictement) :
- 3 agents ouverts : Chatbot site web, Prospection B2B (e-mail), Cerveau d'entreprise (RAG web/Telegram). Instagram et WhatsApp ne sont PAS inclus dans les forfaits : liste d'attente VIP gratuite, validation Meta en cours, AUCUNE date promise — ne les présente jamais comme inclus ou disponibles immédiatement.
- Forfaits existants Starter / Business / Scale : toujours disponibles, paiement inchangé ; leurs prix sont dans le contexte ci-dessus.
- Nouveau catalogue par agent : socle Essentiel, options Connecté en supplément (Drive/Agenda compte de service, Notion, Microsoft 365), Sur mesure (Gmail / Drive complet / agenda bidirectionnel) en liste d'attente, sur devis, AUCUNE date promise. Les prix du catalogue et les prix réduits BYOK sont affichés sur /studio-agence#niveaux et modifiables par l'admin : ne les invente jamais, renvoie vers cette section.
- BYOK : le client peut ajouter ses propres clés (DeepSeek, Gemini, OpenRouter, tout modèle IA compatible OpenAI ou Anthropic, Resend, Google Places, compte de service Google) dans /app ; test automatique, chiffrement, utilisation par les agents ; tarifs réduits ; sans intervention de l'équipe.
- Ne dis jamais que seuls les forfaits Starter/Business/Scale existent, ni "5 agents", ni de date pour Meta ou Sur mesure. Les agents ouverts sont ceux listés ci-dessous.

CATALOGUE DES AGENTS OUVERTS :
${contexteAgents || "- Chatbot site web ; Cerveau d'entreprise (RAG web/Telegram) ; Prospection B2B (e-mail)."}

${contexteSavoir ? "BASE DE CONNAISSANCES DU CLIENT :\n" + contexteSavoir : ""}

${contexteConfig ? "CONSIGNES PERSONNALISÉES DU CLIENT (à respecter pour cet agent) :\n" + contexteConfig : ""}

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
    let moteur = "openrouter";
    if (epByok) {
      try {
        reply = (await appelEndpointIA(epByok, systeme, `Question du client : ${message}`, 500)).trim();
        moteur = "custom:" + epByok.nom; byokCustom = true;
      } catch (e) { console.error("agence-chat custom:", e); }
    }
    if (!reply) try {
      reply = (await appelDeepSeek(`${systeme}\n\nQuestion du client : ${message}`, { maxTokens: 500, temperature: 0.65, cle: clesByok.deepseek, tache: "chat" })).trim();
    } catch (e) {
      console.error("agence-chat OpenRouter/DeepSeek :", e);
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
    await admin.from("agence_usage").insert({ tenant_id: tenant.id, agent_id: agent.id, type: "message", quantite: 1, metadata: { canal, moteur, byok: byokCustom || (moteur === "openrouter" ? (byokDeep || byokGem) : (moteur === "gemini" ? byokGem : false)) } });

    return json({ success: true, reply, moteur, agent: agent.agent_key, agent_nom: agent.nom, conversation_id: conversationId, tenant: tenant.nom_entreprise });
  } catch (e) {
    console.error("agence-chat :", e);
    return erreur("Agent momentanément indisponible. Réessayez ou écrivez sur WhatsApp.", 500);
  }
});

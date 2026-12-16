// ============================================================================
//  agence-chat — agent IA multi-tenant du Studio Agence (web / démo / n8n)
//  Webhook n8n -> cette fonction : contexte tenant + RAG simple + DeepSeek/Gemini.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { appelDeepSeek, appelGemini } from "../_shared/ia.ts";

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

function secours(question: string): string {
  const q = question.toLowerCase();
  if (/prix|tarif|co[uû]t|pack|combien/.test(q)) {
    return "Nos packs démarrent à **990 MAD / mois** (Essentiel, 1 agent), **1 990 MAD / mois** (Pro, 3 agents) et **3 900 MAD / mois** (Agence, les 5 agents). La mise en service et les comptes fournisseurs (Meta, IA, e-mail) sont à part. Dites-moi votre activité et je vous oriente vers le bon pack — ou remplissez le formulaire de configuration sur /studio-agence.";
  }
  if (/whatsapp|instagram|tiktok|meta|site|chatbot|t[eé]l[eé]gram/.test(q)) {
    return "Nous déployons 5 agents : **chatbot site**, **Instagram DM & commentaires**, **WhatsApp commercial**, **prospection e-mail B2B** et **cerveau d'entreprise (RAG)**. Chaque agent est connecté à vos comptes et à votre base de connaissances. Quel canal voulez-vous ouvrir en premier ?";
  }
  return "Je suis Awa, l'assistante du **Studio Agence** d'e-booklive. Je vous aide à choisir votre agent IA (site, Instagram, WhatsApp, prospection B2B ou cerveau d'entreprise), à comprendre les packs et à préparer votre déploiement. Posez-moi votre question — ou configurez votre agent sur /studio-agence.";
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

    let tenant: { id: string; nom_entreprise: string; plan: string; slug: string | null } | null = null;
    if (corps.tenant_id) {
      const { data } = await admin.from("agence_tenants").select("id,nom_entreprise,plan,slug").eq("id", String(corps.tenant_id)).maybeSingle();
      tenant = data as typeof tenant;
    }
    if (!tenant && corps.tenant_key) {
      const { data } = await admin.from("agence_tenants").select("id,nom_entreprise,plan,slug").eq("widget_key", String(corps.tenant_key)).maybeSingle();
      tenant = data as typeof tenant;
    }
    if (!tenant) {
      const slug = String(corps.tenant_slug ?? "studio-agence").trim() || "studio-agence";
      const { data } = await admin.from("agence_tenants").select("id,nom_entreprise,plan,slug").eq("slug", slug).maybeSingle();
      tenant = data as typeof tenant;
    }
    if (!tenant) return erreur("Espace Studio Agence introuvable.", 404);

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
    const { data: plans } = await admin.from("agence_plans").select("code,nom,prix_mad,prix_usd,nb_agents,nb_canaux,conversations,features").order("ordre");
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
    const contextePlans = (plans ?? []).map((p) => `- ${p.nom} : ${p.prix_mad} MAD/mois (≈${p.prix_usd} USD), ${p.nb_agents} agent(s), ${p.nb_canaux} canal(aux), ${p.conversations ?? "illimité"} conversations/mois. ${(p.features ?? []).join(", ")}`).join("\n");
    const contexteSavoir = (knowledge ?? []).map((k) => `### ${k.titre}\n${k.contenu}`).join("\n\n");
    const systeme = `Tu es Awa, l'assistante commerciale et support du Studio Agence d'e-booklive (agence d'agents IA et d'automatisation au Maroc et à l'international).
Tu réponds en français (ou en darija si le client écrit en darija), de façon chaleureuse, brève et concrète.
Tu ne prétends jamais qu'un agent est déjà actif pour le client : le déploiement est fait par l'équipe après configuration.
Tu ne donnes pas de prix hors packs ; pour un devis sur mesure, demande le besoin et invite à /studio-agence#configurer ou WhatsApp +212 691 601 509.
Tu ne promets pas de connexion à un compte sans autorisation du client ; les clés restent chez le client (BYOK).
Si on te demande de l'aide pour un problème technique, demande le nom de l'entreprise, le canal concerné et une capture/description, puis propose un rappel humain.

CATALOGUE DES AGENTS :
${contexteAgents || "- 5 agents IA : site, Instagram, WhatsApp, prospection B2B, cerveau d'entreprise."}

PACKS (tarifs de lancement, hors frais fournisseurs) :
${contextePlans || "- Essentiel 990 MAD/mois · Pro 1 990 MAD/mois · Agence 3 900 MAD/mois"}

${contexteSavoir ? "BASE DE CONNAISSANCES DU CLIENT :\n" + contexteSavoir : ""}

Client : ${tenant.nom_entreprise}. Agent : ${agent.nom}. Canal : ${canal}.
Réponds uniquement par le message à envoyer au client, sans préambule technique.`;

    let reply = "";
    let moteur = "deepseek";
    try {
      reply = (await appelDeepSeek(`${systeme}\n\nQuestion du client : ${message}`, { maxTokens: 500, temperature: 0.65 })).trim();
    } catch (e) {
      console.error("agence-chat DeepSeek :", e);
      try {
        reply = (await appelGemini(`${systeme}\n\nQuestion du client : ${message}`, { maxTokens: 500, temperature: 0.65, modele: "gemini-3.5-flash" })).trim();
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
    await admin.from("agence_usage").insert({ tenant_id: tenant.id, agent_id: agent.id, type: "message", quantite: 1, metadata: { canal, moteur } });

    return json({ success: true, reply, moteur, agent: agent.agent_key, agent_nom: agent.nom, conversation_id: conversationId, tenant: tenant.nom_entreprise });
  } catch (e) {
    console.error("agence-chat :", e);
    return erreur("Agent momentanément indisponible. Réessayez ou écrivez sur WhatsApp.", 500);
  }
});

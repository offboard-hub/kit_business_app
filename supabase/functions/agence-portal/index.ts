// agence-portal — espace client léger Studio Agence (accès par clé widget privée).
// Permet au client de voir son abonnement, ses leads, ses connaissances et d'en ajouter.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { lireSite } from "../_shared/agence-auto.ts";

const MAX_CONNAISSANCES = 60;

async function trouverTenant(admin: any, key: string) {
  if (!key || key.length < 10) return null;
  const { data } = await admin
    .from("agence_tenants")
    .select("id,slug,nom_entreprise,email,telephone,ville,pays,secteur,site_web,plan,statut,objectif,widget_key,telegram_link_code,onboarding_status")
    .eq("widget_key", key)
    .maybeSingle();
  return data;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const admin = adminClient();
    if (req.method === "GET") {
      const url = new URL(req.url);
      const key = (url.searchParams.get("key") || "").trim();
      const tenant = await trouverTenant(admin, key);
      if (!tenant) return erreur("Espace introuvable. Vérifiez votre lien.", 404);
      const [sub, know, leads, conv, msg] = await Promise.all([
        admin.from("subscriptions").select("plan_id,billing,status,expires_at,provider,montant,devise,created_at").eq("tenant_id", tenant.id).order("created_at", { ascending: false }).limit(1),
        admin.from("agence_knowledge").select("id,titre,source,created_at").eq("tenant_id", tenant.id).order("created_at", { ascending: false }).limit(80),
        admin.from("agence_leads").select("nom,email,telephone,besoin,statut,source,created_at").eq("tenant_id", tenant.id).order("created_at", { ascending: false }).limit(20),
        admin.from("agence_conversations").select("id", { count: "exact", head: true }).eq("tenant_id", tenant.id),
        admin.from("agence_messages").select("id", { count: "exact", head: true }).eq("tenant_id", tenant.id),
      ]);
      const subscription = (sub.data && sub.data[0]) || null;
      const telegramCode = tenant.telegram_link_code || "";
      return json({
        success: true,
        tenant: {
          nom_entreprise: tenant.nom_entreprise, email: tenant.email, telephone: tenant.telephone,
          ville: tenant.ville, pays: tenant.pays, secteur: tenant.secteur, site_web: tenant.site_web,
          plan: tenant.plan, statut: tenant.statut, widget_key: tenant.widget_key,
        },
        subscription,
        telegram_link_code: telegramCode,
        telegram_url: telegramCode ? `https://t.me/StudiaAgentIAMaroc_bot?start=${telegramCode}` : null,
        snippet: `<script src="https://e-booklive.offboard-hub.com/studio-agence/widget.js" data-key="${tenant.widget_key}" defer></script>`,
        knowledge: know.data || [],
        leads: leads.data || [],
        stats: { conversations: conv.count || 0, messages: msg.count || 0, leads: (leads.data || []).length, knowledge: (know.data || []).length },
      });
    }
    if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const key = String(b.key ?? "").trim();
    const action = String(b.action ?? "").trim();
    const tenant = await trouverTenant(admin, key);
    if (!tenant) return erreur("Espace introuvable. Vérifiez votre lien.", 404);
    if (action === "add_text" || action === "add_url") {
      const { count } = await admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", tenant.id);
      if ((count || 0) >= MAX_CONNAISSANCES) return erreur("Limite de documents atteinte (60). Contactez-nous pour passer en revue votre base.", 400);
      let titre = String(b.titre ?? "").trim().slice(0, 140);
      let contenu = String(b.contenu ?? "").trim().slice(0, 9000);
      let source = "client";
      let tags: string[] = ["client"];
      if (action === "add_url") {
        const url = String(b.url ?? "").trim();
        const lu = await lireSite(url);
        if (!lu.ok || !lu.texte) return erreur("Impossible de lire cette page : " + (lu.error || "contenu vide"), 400);
        titre = titre || `Page web — ${(lu.titre || url).slice(0, 110)}`;
        contenu = `${lu.titre ? lu.titre + "\n\n" : ""}${lu.texte}`.slice(0, 9000);
        source = "site_web";
        tags = ["client", "site_web"];
      } else {
        if (contenu.length < 30) return erreur("Le contenu est trop court (30 caractères minimum).", 400);
      }
      if (!titre) titre = `Document client — ${new Date().toLocaleDateString("fr-FR")}`;
      const { data, error } = await admin.from("agence_knowledge").insert({ tenant_id: tenant.id, titre, contenu, source, tags }).select("id,titre,source,created_at").single();
      if (error) { console.error("agence-portal add:", error.message); return erreur("Ajout impossible pour le moment.", 500); }
      return json({ success: true, knowledge: data, message: "Connaissance ajoutée : votre agent l'utilisera dans ses réponses." });
    }
    return erreur("Action inconnue (add_text | add_url).", 400);
  } catch (e) {
    console.error("agence-portal:", e);
    return erreur("Erreur interne de l'espace client.", 500);
  }
});

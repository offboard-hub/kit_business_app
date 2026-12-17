// waitlist-submit — liste d'attente "Sur mesure" (public, anti-spam : honeypot + rate-limit IP + doublon).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";

const BUDGETS = ["<500", "500-1500", "1500-3000", ">3000"];
const RATE_MAX = 5;
const RATE_FENETRE_MIN = 10;

async function hashIp(ip: string): Promise<string> {
  const sel = (Deno.env.get("WAITLIST_IP_SALT") ?? "studio-agence-waitlist-2026").trim();
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sel + "|" + ip));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    // Champ piège : si rempli, on répond OK sans rien enregistrer.
    if (String(b.honeypot ?? "").trim() !== "" || String(b.website ?? "").trim() !== "") return json({ success: true });
    const email = String(b.email ?? "").trim().toLowerCase().slice(0, 160);
    const nom = String(b.nom ?? "").trim().slice(0, 90);
    const entreprise = String(b.entreprise ?? "").trim().slice(0, 120);
    const telephone = String(b.telephone ?? "").trim().slice(0, 40);
    const optionId = String(b.option_id ?? "").trim();
    const budget = String(b.budget_mensuel ?? "").trim();
    const message = String(b.message ?? "").trim().slice(0, 1500);
    const consentement = b.consentement === true;
    const byok = b.byok === true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Renseignez un e-mail valide.", 400);
    if (!nom && !entreprise) return erreur("Renseignez votre nom ou votre entreprise.", 400);
    if (!consentement) return erreur("Le consentement est obligatoire pour être recontacté.", 400);
    if (!BUDGETS.includes(budget)) return erreur("Choisissez une tranche de budget.", 400);
    if (!/^[0-9a-f-]{36}$/i.test(optionId)) return erreur("Option invalide.", 400);

    const admin = adminClient();
    const { data: option } = await admin.from("catalog_items").select("id,nom,statut,actif").eq("id", optionId).maybeSingle();
    if (!option || !option.actif) return erreur("Option introuvable.", 400);
    if (option.statut !== "liste_attente") return erreur("Cette option est disponible : demandez une démo ou un devis.", 400);

    // Anti-spam : 5 demandes max / 10 min / IP (IP uniquement hachée, jamais stockée en clair).
    const fwd = req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "inconnue";
    const ip = fwd.split(",")[0].trim().slice(0, 80);
    const ipHash = await hashIp(ip);
    const depuis = new Date(Date.now() - RATE_FENETRE_MIN * 60_000).toISOString();
    const { count } = await admin.from("waitlist_options").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", depuis);
    if ((count || 0) >= RATE_MAX) return erreur("Trop de demandes envoyées. Réessayez dans quelques minutes.", 429);

    // E-mail unique par option.
    const { data: deja } = await admin.from("waitlist_options").select("id").eq("option_id", optionId).ilike("email", email).maybeSingle();
    if (deja) return json({ success: true, duplicate: true, message: "Votre demande est déjà enregistrée pour cette option. Nous vous contactons prochainement." });

    const { data: row, error } = await admin.from("waitlist_options").insert({
      email, nom: nom || null, entreprise: entreprise || null, telephone: telephone || null,
      option_id: optionId, budget_mensuel: budget, message: message || null, consentement: true,
      byok, ip_hash: ipHash, source: "site_catalogue",
    }).select("id,lead_id").single();
    if (error) {
      if (String(error.code) === "23505") return json({ success: true, duplicate: true });
      console.error("waitlist-submit:", error.message);
      return erreur("Enregistrement impossible pour le moment.", 500);
    }
    // Le trigger waitlist_creer_lead a créé le lead ; on met à jour byok + source si besoin.
    if (row?.lead_id && byok) await admin.from("leads").update({ byok: true }).eq("id", row.lead_id);
    // Alerte admin immédiate (l'outbox + le timer servent de file de secours/retry).
    const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
    if (cronKey) {
      try {
        await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(12_000) });
      } catch (e) { console.error("waitlist-submit notify:", e); }
    }
    return json({ success: true, reference: String(row?.id || "").slice(0, 8).toUpperCase(), message: "Votre demande est enregistrée. Nous vous contactons pour qualifier votre besoin — aucune date n'est promise." });
  } catch (e) {
    console.error("waitlist-submit:", e);
    return erreur("Erreur interne.", 500);
  }
});

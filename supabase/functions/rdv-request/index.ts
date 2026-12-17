// rdv-request — demande de créneau sans Cal.com (fallback public, honeypot + rate-limit IP).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";

async function hashIp(ip: string): Promise<string> {
  const sel = (Deno.env.get("WAITLIST_IP_SALT") ?? "studio-agence-waitlist-2026").trim();
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sel + "|" + ip));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    if (String(b.honeypot ?? "").trim() !== "") return json({ success: true });
    const email = String(b.email ?? "").trim().toLowerCase().slice(0, 160);
    const nom = String(b.nom ?? "").trim().slice(0, 90);
    const entreprise = String(b.entreprise ?? "").trim().slice(0, 120);
    const telephone = String(b.telephone ?? "").trim().slice(0, 40);
    const message = String(b.message ?? "").trim().slice(0, 1500);
    const dateBrute = String(b.date ?? "").trim();
    const consentement = b.consentement === true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Renseignez un e-mail valide.", 400);
    if (!nom && !entreprise) return erreur("Renseignez votre nom ou votre entreprise.", 400);
    if (!consentement) return erreur("Le consentement est obligatoire.", 400);
    const t = Date.parse(dateBrute);
    if (!isFinite(t)) return erreur("Choisissez une date et une heure.", 400);
    const maintenant = Date.now();
    if (t < maintenant + 30 * 60 * 1000) return erreur("Choisissez un créneau au moins 30 minutes dans le futur.", 400);
    if (t > maintenant + 90 * 86400000) return erreur("Choisissez un créneau dans les 90 prochains jours.", 400);
    const dateIso = new Date(t).toISOString();
    const fwd = req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "inconnue";
    const ipHash = await hashIp(fwd.split(",")[0].trim().slice(0, 80));
    const admin = adminClient();
    const depuis = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("appointments").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", depuis);
    if ((count || 0) >= 5) return erreur("Trop de demandes. Réessayez dans une heure ou écrivez-nous sur WhatsApp.", 429);

    let { data: lead } = await admin.from("leads").select("id,nom,entreprise,email,statut,telephone").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!lead) {
      const { data: cree, error } = await admin.from("leads").insert({ source: "appointment", email, nom: nom || null, entreprise: entreprise || null, telephone: telephone || null, consentement: true, statut: "rdv_planifie", notes_admin: "Demande de créneau (formulaire interne)", lang: "fr" }).select("id,nom,entreprise,email,statut,telephone").single();
      if (error) { console.error("rdv-request lead:", error.message); return erreur("Enregistrement impossible.", 500); }
      lead = cree;
    } else {
      if (lead.statut !== "paye") await admin.from("leads").update({ statut: "rdv_planifie", ...(nom && !lead.nom ? { nom } : {}), ...(entreprise && !lead.entreprise ? { entreprise } : {}), ...(telephone && !lead.telephone ? { telephone } : {}) }).eq("id", lead.id);
    }
    const { data: appt, error: apptErr } = await admin.from("appointments").insert({
      lead_id: lead.id, date: dateIso, statut: "planifie", source: "manuel",
      notes: "Demande de créneau — à confirmer" + (message ? " : " + message : ""), ip_hash: ipHash,
    }).select("id").single();
    if (apptErr) { console.error("rdv-request appointment:", apptErr.message); return erreur("Enregistrement du rendez-vous impossible.", 500); }
    let dateFr = dateIso;
    try { dateFr = new Date(dateIso).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca", dateStyle: "full", timeStyle: "short" }); } catch (_) {}
    const payload = { appointment_id: appt.id, lead_id: lead.id, nom: nom || lead.nom || "", entreprise: entreprise || lead.entreprise || "", email, date: dateFr, statut: "demande", trigger: "FORMULAIRE_INTERNE" };
    await admin.from("telegram_outbox").upsert({ kind: "appointment_new", payload, dedupe_key: "appointment_request:" + appt.id }, { onConflict: "dedupe_key", ignoreDuplicates: true });
    await admin.from("audit_log").insert({ client_id: null, user_id: null, action: "rdv_demande_interne", cible: appt.id, details: { email, date: dateIso } });
    const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
    if (cronKey) {
      try { await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(10_000) }); } catch (_) {}
    }
    return json({ success: true, reference: String(appt.id).slice(0, 8).toUpperCase(), message: "Demande de créneau enregistrée. Nous confirmons le rendez-vous par e-mail ou WhatsApp sous 24h ouvrées." });
  } catch (e) {
    console.error("rdv-request:", e);
    return erreur("Erreur interne.", 500);
  }
});

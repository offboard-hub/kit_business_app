// notify-admin — envoie les alertes en attente (outbox) sur Telegram admin, avec retry.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { cleCronValide, envoyerTelegramAdmin } from "../_shared/telegram.ts";

function fmtDate(iso?: string): string {
  try { return new Date(iso || Date.now()).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" }); } catch (_) { return String(iso || ""); }
}

function formater(kind: string, p: Record<string, any>): string {
  if (kind === "waitlist_new") {
    return ["🆕 Nouvelle demande — liste d'attente Sur mesure", "", `Option : ${p.option || "Sur mesure"}`, `Entreprise : ${p.entreprise || "—"}`, `Nom : ${p.nom || "—"}`, `Budget : ${p.budget || "—"} MAD/mois`, `E-mail : ${p.email || "—"}`, `BYOK : ${p.byok ? "oui (clés du client)" : "non"}`, `Reçue : ${fmtDate(p.created_at)}`, "", "👉 Admin : https://e-booklive.offboard-hub.com/admin"].join("\n");
  }
  if (kind === "ticket_reply_admin") {
    return ["💬 Nouvelle réponse client sur un ticket", "", `Client : ${p.entreprise || "—"}`, `Sujet : ${p.sujet || "—"}`, `Réponse : ${String(p.message || "").slice(0, 300)}`, "", "👉 Répondre dans l’admin : https://e-booklive.offboard-hub.com/admin/tickets"].join("\n");
  }
  if (kind === "ticket_new") {
    return ["🎫 Nouveau ticket support", "", `Client : ${p.entreprise || "—"}`, `Sujet : ${p.sujet || "—"}`, `Priorité : ${p.priorite || "normale"}`, `Message : ${String(p.message || "").slice(0, 280)}`, "", "👉 Admin : https://e-booklive.offboard-hub.com/admin"].join("\n");
  }
  if (kind === "deletion_request") {
    return ["🗑️ Demande de suppression d’espace client", "", `Client : ${p.entreprise || "—"}`, `E-mail : ${p.email || "—"}`, `Client ID : ${p.client_id || "—"}`, `Demande : ${p.request_id || "—"}`, "", "À traiter dans l’admin (vérifier identité, exporter si besoin, supprimer).", "👉 Admin : https://e-booklive.offboard-hub.com/admin"].join("\n");
  }
  if (kind === "quote_paid") {
    const t = p.type === "acompte" ? "Acompte" : (p.type === "solde" ? "Solde" : "Paiement unique");
    return ["💳 Paiement reçu — devis " + (p.quote_numero || ""), "", `Client : ${p.entreprise || "—"} (${p.nom || "—"})`, `Type : ${t}`, `Montant : ${Number(p.montant || 0).toLocaleString("fr-FR")} ${p.devise || ""}`, p.full ? "✅ Devis intégralement payé" : "⏳ Acompte reçu — solde restant dû", "", "👉 Admin : https://e-booklive.offboard-hub.com/admin/devis"].join("\n");
  }
  if (kind === "appointment_new") {
    const demande = p.statut === "demande";
    return [demande ? "📅 Demande de créneau (à confirmer)" : "📅 Nouveau rendez-vous", "", `Client : ${p.entreprise || p.nom || "—"}`, `Contact : ${p.email || "—"}`, `Date : ${p.date || "—"}`, `Statut : ${demande ? "Demande — à confirmer" : (p.statut || "planifie")}`, "", "👉 Admin : https://e-booklive.offboard-hub.com/admin/devis"].join("\n");
  }
  if (kind === "seuil_atteint") {
    return ["🎯 Seuil d'intérêt atteint", "", `Option : ${p.option || "Sur mesure"}`, `Demandes : ${p.count || "?"} / ${p.seuil || "?"}`, "", "C'est le moment de décider : lancer la vérification Google (CASA) / préparer l'offre Sur mesure, ou ajuster le seuil dans l'admin.", "", "👉 Admin : https://e-booklive.offboard-hub.com/admin/demandes"].join("\n");
  }
  if (kind === "daily_summary") {
    return String(p.text || "📊 Résumé quotidien Studio Agence");
  }
  return `Notification ${kind}\n${JSON.stringify(p).slice(0, 800)}`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!cleCronValide(req)) return erreur("Accès refusé.", 401);
  try {
    const admin = adminClient();
    const nowIso = new Date().toISOString();
    const { data: rows, error } = await admin.from("telegram_outbox").select("id,kind,payload,attempts,statut,next_retry_at").eq("statut", "pending").or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`).order("created_at", { ascending: true }).limit(20);
    if (error) { console.error("notify-admin select:", error.message); return erreur("Lecture outbox impossible.", 500); }
    let sent = 0, failed = 0, restants = 0;
    const delais = [60, 300, 900, 3600, 7200];
    for (const row of (rows || [])) {
      const texte = formater(row.kind, row.payload || {});
      const res = await envoyerTelegramAdmin(texte);
      const essais = (row.attempts || 0) + 1;
      if (res.ok) {
        await admin.from("telegram_outbox").update({ statut: "sent", sent_at: new Date().toISOString(), attempts: essais, last_error: null, next_retry_at: null }).eq("id", row.id);
        sent++;
      } else {
        const echecDef = essais >= 5;
        const prochain = new Date(Date.now() + delais[Math.min(essais - 1, delais.length - 1)] * 1000).toISOString();
        await admin.from("telegram_outbox").update({ statut: echecDef ? "failed" : "pending", attempts: essais, last_error: res.error || "Erreur Telegram", next_retry_at: echecDef ? null : prochain }).eq("id", row.id);
        failed++; if (!echecDef) restants++;
      }
    }
    return json({ success: true, pending_initial: (rows || []).length, sent, failed, restants });
  } catch (e) {
    console.error("notify-admin:", e);
    return erreur("Erreur interne notifications.", 500);
  }
});

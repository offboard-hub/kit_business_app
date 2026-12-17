// ============================================================================
//  cv-africa-verify — vérifie SasPay puis génère et envoie le CV par Resend.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { estPaysSasPay } from "../_shared/countries.ts";
import { sessionDepuisRequete, statutSession } from "../_shared/saspay.ts";
import { verifierPaiementYoucan } from "../_shared/youcan.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as { order?: string; token?: string; session_id?: string };
    const orderId = String(corps.order ?? corps.token ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return erreur("Commande invalide.");

    const admin = adminClient();
    const { data: commande, error: erreurCommande } = await admin.storage
      .from("ebooks")
      .download(`orders/${orderId}.json`);
    if (erreurCommande || !commande) return erreur("Commande introuvable.", 404);
    const payload = JSON.parse(await commande.text()) as Record<string, unknown>;

    if (payload.adminGratuit !== true) {
      const sessionId = String(corps.session_id ?? "").trim() ||
        sessionDepuisRequete(new URL(req.url), corps as Record<string, unknown>) || "";
      const pays = String(payload.pays ?? "");
      if (sessionId) {
        // Pays SasPay : session de paiement SasPay.
        const session = await statutSession(sessionId);
        if (!["SUCCESS", "PAID", "COMPLETED"].includes(session.statut.toUpperCase())) {
          return json({ success: false, paid: false, statut: session.statut, message: "Paiement non confirmé." });
        }
      } else if (estPaysSasPay(pays)) {
        return json({ success: false, paid: false, message: "Session SasPay introuvable." });
      } else {
        // Pays YouCan (Maroc, zone euro, reste du monde) : transaction YouCan.
        const verification = await verifierPaiementYoucan(orderId);
        if (!verification.paid) {
          return json({
            success: false,
            paid: false,
            ...(verification.statut ? { statut: verification.statut } : {}),
            message: verification.message,
          });
        }
      }
    }

    const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const reponse = await fetch(`${url}/functions/v1/cv-africa`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${service}` },
      body: JSON.stringify({
        prenom: payload.prenom,
        nom: payload.nom,
        email: payload.email,
        telephone: payload.telephone,
        ville: payload.ville,
        poste: payload.poste,
        formation: payload.formation,
        experiences: payload.experiences,
        parcours: payload.parcours,
        photo_base64: payload.photo_base64,
        competences: payload.competences,
        langues: payload.langues,
        qualites: payload.qualites,
        template: payload.template,
        offre: payload.offre,
        envoyer: true,
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const resultat = await reponse.json().catch(() => ({}));
    if (!reponse.ok || resultat.success !== true) {
      return erreur(resultat?.error ?? "Génération du CV impossible après paiement.", 502);
    }
    return json({
      success: true,
      paid: true,
      email_envoye: resultat.email_envoye === true,
      message: resultat.message ?? "CV généré.",
    });
  } catch (e) {
    console.error("cv-africa-verify :", e);
    return erreur(e instanceof Error ? e.message : "Vérification impossible.", 500);
  }
});

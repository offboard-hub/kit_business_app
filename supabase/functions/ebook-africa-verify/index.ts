// ============================================================================
//  ebook-africa-verify — vérifie SasPay (ou livraison admin live) puis envoie
//  le livre Objectif Entretien par Resend depuis le stockage privé.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { estPaysSasPay } from "../_shared/countries.ts";
import { sessionDepuisRequete, statutSession } from "../_shared/saspay.ts";
import { verifierPaiementYoucan } from "../_shared/youcan.ts";

function base64(bytes: Uint8Array): string {
  let t = "";
  for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(t);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as { order?: string; token?: string; session_id?: string };
    const orderId = String(corps.order ?? corps.token ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return erreur("Commande invalide.");

    const admin = adminClient();
    const { data: fichierCommande, error: erreurCommande } = await admin.storage
      .from("ebooks")
      .download(`orders/${orderId}.json`);
    if (erreurCommande || !fichierCommande) return erreur("Commande introuvable.", 404);
    const payload = JSON.parse(await fichierCommande.text()) as Record<string, unknown>;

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
        return json({ success: false, paid: false, message: "Session de paiement introuvable." });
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

    const { data: fichier, error } = await admin.storage
      .from("ebooks")
      .download("afrique/objectif-entretien-48h.pdf");
    if (error || !fichier) throw new Error(`PDF indisponible : ${error?.message ?? "fichier absent"}`);
    const octets = new Uint8Array(await fichier.arrayBuffer());
    const cle = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RESEND_FROM_EMAIL") ??
      "e-booklive <bonjour@e-booklive.offboard-hub.com>";
    if (!cle) throw new Error("RESEND_API_KEY non configurée.");

    const reponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [payload.email],
        subject: "Votre livre Objectif Entretien est prêt",
        html: `<div style="font-family:Arial;max-width:600px;margin:auto;color:#222">
          <h2 style="color:#12233d">Objectif Entretien — votre livre est prêt</h2>
          <p>Merci ${payload.prenom ?? ""}. Votre guide des 48 heures est en pièce jointe.</p>
          <p style="font-size:12px;color:#666">Ebook Africa · e-booklive</p>
        </div>`,
        attachments: [{ filename: "Objectif-Entretien-48h.pdf", content: base64(octets) }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const donnees = await reponse.json().catch(() => ({}));
    if (!reponse.ok) return erreur(donnees?.message ?? `Resend HTTP ${reponse.status}`, 502);
    return json({
      success: true,
      paid: true,
      email_envoye: true,
      message: "Votre livre a été envoyé par email.",
    });
  } catch (e) {
    console.error("ebook-africa-verify :", e);
    return erreur(e instanceof Error ? e.message : "Livraison impossible.", 500);
  }
});

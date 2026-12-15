// ============================================================================
//  studio-relance — rappels email avant expiration (J-3 / J-1) via Resend.
//
//  Appelé quotidiennement (cron-job.org ou pg_cron). Parcourt les abonnements
//  ACTIF arrivant à expiration sous 3 jours, envoie UN SEUL rappel par jalon
//  (J3 puis J1) avec un lien de réouverture, et journalise `dernier_rappel`.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { SITE_URL, lienAideWhatsApp } from "../_shared/config.ts";
import { envoyerEmail } from "../_shared/delivery.ts";

interface Abonnement {
  id: string;
  email: string;
  nom_activite: string;
  expires_at: string | null;
  dernier_rappel: string | null;
}

function emailRelance(a: Abonnement, jalon: "J3" | "J1"): string {
  const delai = jalon === "J3" ? "3 jours" : "24 heures";
  const bouton =
    `<a href="${SITE_URL}/studio-live" style="display:inline-block;background:linear-gradient(90deg,#F7D488,#E7B84B);color:#090D16;font-weight:800;text-decoration:none;padding:15px 26px;border-radius:14px;">Réactiver mon Studio Live</a>`;

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#090D16;font-family:'Segoe UI',Arial,sans-serif;color:#E2E8F0;">
  <div style="max-width:600px;margin:0 auto;padding:34px 20px;">
    <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#F7D488;margin:0 0 20px 0;">e-booklive · Studio Live</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 12px 0;color:#F8FAFC;">Votre Studio Live expire dans ${delai} ⏳</h1>
    <p style="font-size:16px;line-height:1.7;color:#94A3B8;margin:0 0 22px 0;">
      Bonjour, votre accès au Studio Live <strong style="color:#F8FAFC;">${a.nom_activite}</strong>
      expire dans ${delai}. Aucun prélèvement automatique n'aura lieu : votre régie,
      votre chat IA et votre Livre Guide se mettront simplement en pause.
      Vos fiches produits restent conservées.
    </p>
    <p style="margin:0 0 26px 0;">${bouton}</p>
    <p style="font-size:14px;line-height:1.7;color:#94A3B8;margin:0 0 24px 0;">
      Une question ? <a href="${lienAideWhatsApp()}" style="color:#F7D488;">Écrivez-nous sur WhatsApp</a>.
    </p>
    <p style="font-size:12px;color:#64748B;">© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  // Protection par secret (planificateur externe : cron-job.org / pg_cron).
  const secret = req.headers.get("x-cron-secret") ??
    new URL(req.url).searchParams.get("secret") ?? "";
  if (secret !== (Deno.env.get("CRON_SECRET") ?? "")) {
    return erreur("Non autorisé.", 401);
  }

  try {
    const admin = adminClient();
    const maintenant = Date.now();
    const dans3jours = new Date(maintenant + 3 * 86400000).toISOString();

    const { data, error } = await admin
      .from("studio_subscriptions")
      .select("id, email, nom_activite, expires_at, dernier_rappel")
      .eq("status", "ACTIF")
      .not("expires_at", "is", null)
      .gte("expires_at", new Date(maintenant).toISOString())
      .lte("expires_at", dans3jours);

    if (error) throw new Error(`Lecture des abonnements impossible : ${error.message}`);

    const abonnements = (data ?? []) as Abonnement[];
    let envoyes = 0;

    for (const a of abonnements) {
      if (!a.expires_at) continue;
      const joursRestants = Math.ceil((new Date(a.expires_at).getTime() - maintenant) / 86400000);
      const jalon: "J3" | "J1" = joursRestants >= 2 ? "J3" : "J1";
      if (a.dernier_rappel === jalon) continue;

      const envoi = await envoyerEmail({
        to: a.email,
        subject: `Votre Studio Live expire ${jalon === "J3" ? "dans 3 jours" : "demain"} — réactivez en 1 clic`,
        html: emailRelance(a, jalon),
      });

      if (envoi.ok) {
        await admin
          .from("studio_subscriptions")
          .update({ dernier_rappel: jalon })
          .eq("id", a.id);
        envoyes++;
      } else {
        console.error("Relance non envoyée :", envoi.error);
      }
    }

    return json({ success: true, envoyes });
  } catch (erreurInterne) {
    console.error("studio-relance :", erreurInterne);
    return erreur(
      erreurInterne instanceof Error ? erreurInterne.message : "Relance impossible.",
      500,
    );
  }
});

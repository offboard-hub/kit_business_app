// ============================================================================
//  studio-relance — cycle de vie Studio Live (cron quotidien).
//
//  1. Rappels payants J-3 / J-1 (lien de réactivation).
//  2. Passage des abonnements échus en EXPIRE + email de mise en pause.
//  3. Rappel de fin d'essai (J-1) + email de pause de l'essai.
//  4. Fermeture des sessions encore ouvertes des accès expirés.
//
//  Protégé par CRON_SECRET (en-tête x-cron-secret).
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

interface Essai {
  user_id: string;
  trial_ends_at: string;
  rappel_envoye: boolean;
  pause_envoyee: boolean;
}

function bouton(label: string, url: string, couleur = "#E7B84B"): string {
  return `<a href="${url}" style="display:inline-block;background:${couleur};color:#0E1B2A;font-weight:800;text-decoration:none;padding:15px 26px;border-radius:14px;">${label}</a>`;
}

function emailRelance(a: Abonnement, jalon: "J3" | "J1"): string {
  const delai = jalon === "J3" ? "3 jours" : "24 heures";
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#090D16;font-family:'Segoe UI',Arial,sans-serif;color:#E2E8F0;">
  <div style="max-width:600px;margin:0 auto;padding:34px 20px;">
    <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#F7D488;margin:0 0 20px 0;">e-booklive · Studio Live</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 12px 0;color:#F8FAFC;">Votre Studio Live expire dans ${delai}</h1>
    <p style="font-size:16px;line-height:1.7;color:#94A3B8;margin:0 0 22px 0;">
      Bonjour, votre accès au Studio Live <strong style="color:#F8FAFC;">${a.nom_activite}</strong>
      expire dans ${delai}. Aucun prélèvement automatique n'aura lieu : votre régie,
      votre chat IA et votre Livre Guide se mettront simplement en pause.
      Vos fiches produits restent conservées.
    </p>
    <p style="margin:0 0 26px 0;">${bouton("Réactiver mon Studio Live", `${SITE_URL}/studio-live`)}</p>
    <p style="font-size:14px;line-height:1.7;color:#94A3B8;margin:0 0 24px 0;">
      Une question ? <a href="${lienAideWhatsApp()}" style="color:#F7D488;">Écrivez-nous sur WhatsApp</a>.
    </p>
    <p style="font-size:12px;color:#64748B;">© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

function emailPause(nom: string, delai: string): string {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#090D16;font-family:'Segoe UI',Arial,sans-serif;color:#E2E8F0;">
  <div style="max-width:600px;margin:0 auto;padding:34px 20px;">
    <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#F7D488;margin:0 0 20px 0;">e-booklive · Studio Live</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 12px 0;color:#F8FAFC;">Votre Studio Live est en pause</h1>
    <p style="font-size:16px;line-height:1.7;color:#94A3B8;margin:0 0 22px 0;">
      ${nom ? `L'accès <strong style="color:#F8FAFC;">${nom}</strong>` : "Votre accès"} ${delai}.
      Votre régie, votre chat IA et votre Livre Guide sont en pause. Vos fiches produits
      et vos sessions restent conservées : dès que vous reprenez un Pass 30 jours,
      tout se rouvre automatiquement.
    </p>
    <p style="margin:0 0 26px 0;">${bouton("Reprendre le Studio Live", `${SITE_URL}/studio-live`)}</p>
    <p style="font-size:14px;line-height:1.7;color:#94A3B8;margin:0 0 24px 0;">
      Une question ? <a href="${lienAideWhatsApp()}" style="color:#F7D488;">Écrivez-nous sur WhatsApp</a>.
    </p>
    <p style="font-size:12px;color:#64748B;">© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

function emailEssai(nom: string, delai: string, pause: boolean): string {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#090D16;font-family:'Segoe UI',Arial,sans-serif;color:#E2E8F0;">
  <div style="max-width:600px;margin:0 auto;padding:34px 20px;">
    <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#F7D488;margin:0 0 20px 0;">e-booklive · Studio Live</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 12px 0;color:#F8FAFC;">${pause ? "Votre essai Studio Live est terminé" : "Votre essai Studio Live se termine bientôt"}</h1>
    <p style="font-size:16px;line-height:1.7;color:#94A3B8;margin:0 0 22px 0;">
      ${nom ? `Bonjour, votre essai <strong style="color:#F8FAFC;">${nom}</strong>` : "Votre essai gratuit"} ${delai}.
      ${pause
        ? "La régie et le chat IA sont en pause. Vos fiches et votre session restent conservées : prenez un Pass 30 jours pour tout rouvrir."
        : "Il vous reste moins de 24 heures pour tester la régie, le chat IA et la Vitrine Miroir. Passez au Pass 30 jours pour garder votre salle ouverte et votre chat illimité."}
    </p>
    <p style="margin:0 0 26px 0;">${bouton("Passer au Pass 30 jours", `${SITE_URL}/studio-live`)}</p>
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

  const secret = req.headers.get("x-cron-secret") ??
    new URL(req.url).searchParams.get("secret") ?? "";
  const attendu = Deno.env.get("CRON_SECRET") ?? "";
  if (!attendu || secret !== attendu) return erreur("Non autorisé.", 401);

  try {
    const admin = adminClient();
    const maintenant = Date.now();
    const maintenantIso = new Date(maintenant).toISOString();
    const dans3Jours = new Date(maintenant + 3 * 86400000).toISOString();
    const dans1Jour = new Date(maintenant + 1 * 86400000).toISOString();

    let rappels = 0;
    let pauses = 0;

    // 1. Expiration des abonnements payés échus + email de pause.
    const { data: echus } = await admin
      .from("studio_subscriptions")
      .select("id, email, nom_activite, expires_at, user_id")
      .eq("status", "ACTIF")
      .not("expires_at", "is", null)
      .lte("expires_at", maintenantIso);
    for (const a of (echus ?? []) as Array<Abonnement & { user_id: string | null }>) {
      await envoyerEmail({
        to: a.email,
        subject: "Votre Studio Live est en pause — reprenez quand vous voulez",
        html: emailPause(a.nom_activite, "est arrivé à échéance"),
      });
      await admin
        .from("studio_subscriptions")
        .update({ status: "EXPIRE", pause_envoyee: true })
        .eq("id", a.id);
      if (a.user_id) {
        await admin
          .from("studio_live_sessions")
          .update({ statut: "TERMINE" })
          .eq("user_id", a.user_id)
          .in("statut", ["PRET", "EN_DIRECT"]);
      }
      pauses++;
    }

    // 2. Rappels payants J-3 / J-1.
    const { data, error } = await admin
      .from("studio_subscriptions")
      .select("id, email, nom_activite, expires_at, dernier_rappel")
      .eq("status", "ACTIF")
      .not("expires_at", "is", null)
      .gte("expires_at", maintenantIso)
      .lte("expires_at", dans3Jours);
    if (error) throw new Error(`Lecture des abonnements impossible : ${error.message}`);

    for (const a of (data ?? []) as Abonnement[]) {
      if (!a.expires_at) continue;
      const millisecondes = new Date(a.expires_at).getTime() - maintenant;
      const jalon: "J3" | "J1" = millisecondes <= 86400000 ? "J1" : "J3";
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
        rappels++;
      } else {
        console.error("Relance non envoyée :", envoi.error);
      }
    }

    // 3. Essais : rappel J-1 puis pause à l'expiration.
    const { data: essais } = await admin
      .from("live_subscriptions")
      .select("user_id, trial_ends_at, rappel_envoye, pause_envoyee")
      .eq("is_trial", true)
      .lte("trial_ends_at", dans1Jour)
      .eq("pause_envoyee", false);
    for (const e of (essais ?? []) as Essai[]) {
      const { data: utilisateur } = await admin.auth.admin.getUserById(e.user_id);
      const email = utilisateur?.user?.email ?? "";
      if (!email) continue;
      const nom = (utilisateur?.user?.user_metadata?.full_name ?? "") as string;
      const expire = new Date(e.trial_ends_at).getTime() <= maintenant;
      if (!expire && !e.rappel_envoye) {
        const envoi = await envoyerEmail({
          to: email,
          subject: "Votre essai Studio Live se termine demain",
          html: emailEssai(nom, "se termine dans moins de 24 heures", false),
        });
        if (envoi.ok) {
          await admin.from("live_subscriptions").update({ rappel_envoye: true }).eq("user_id", e.user_id);
          rappels++;
        }
      } else if (expire && !e.pause_envoyee) {
        const envoi = await envoyerEmail({
          to: email,
          subject: "Votre essai Studio Live est terminé — reprenez quand vous voulez",
          html: emailEssai(nom, "est arrivé à échéance", true),
        });
        if (envoi.ok) {
          await admin.from("live_subscriptions").update({ pause_envoyee: true }).eq("user_id", e.user_id);
          pauses++;
        }
      }
    }

    return json({ success: true, rappels, pauses });
  } catch (erreurInterne) {
    console.error("studio-relance :", erreurInterne);
    return erreur(
      erreurInterne instanceof Error ? erreurInterne.message : "Relance impossible.",
      500,
    );
  }
});

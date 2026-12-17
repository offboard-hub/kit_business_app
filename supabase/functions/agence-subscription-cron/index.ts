// ============================================================================
//  agence-subscription-cron — cycle de vie des abonnements Studio Agence.
//  Déployée avec --no-verify-jwt mais protégée par un secret de cron :
//    en-tête `x-cron-key` (ou `x-cron-secret`) = CRON_SECRET ou RESEARCH_API_KEY
//    (secrets Edge). Sans clé valide → 401.
//
//  (a) Expiration : les abonnements `active` dont expires_at < now() passent en
//      `expired` ; si le tenant n'a plus d'abonnement actif, ses agents passent
//      en `pause` (marqueur config.pause_raison='abonnement_expire') et le
//      tenant en `suspendu`. AUCUNE donnée n'est supprimée.
//  (b) Rappels par e-mail (Resend via l'expéditeur existant) :
//      - J-3 : active, expires_at ∈ (now, now+3j], reminder_sent=false ;
//      - Jour J : expires_at <= now, reminder_j0_sent=false (actif ou expiré).
//      Lien : ${SITE_URL}/studio-agence/?renouveler=<subscription_id>.
//      Les flags sont posés de façon idempotente (claim conditionnel) ; en cas
//      d'échec d'envoi, le flag est remis à false pour retenter au prochain run.
//
//  Idempotent : un second appel immédiat ne renvoie rien de nouveau.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { SITE_URL } from "../_shared/config.ts";
import { envoyerEmail } from "../_shared/delivery.ts";
import { mettreAgentsEnPauseAgence, type SubscriptionAgence } from "../_shared/agence-subscriptions.ts";

const JOUR_MS = 86400000;
const NOMS_FORFAITS: Record<string, string> = {
  starter: "Starter",
  business: "Business",
  scale: "Scale",
};

function echapperHtml(valeur: string): string {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dateFr(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  try {
    return d.toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Africa/Casablanca",
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function lienRenouvellement(subId: string): string {
  return `${SITE_URL}/studio-agence/?renouveler=${encodeURIComponent(subId)}`;
}

function bouton(label: string, url: string): string {
  return `<a href="${url}" style="display:inline-block;background:#E7B84B;color:#0E1B2A;font-weight:800;text-decoration:none;padding:15px 26px;border-radius:14px;">${label}</a>`;
}

function emailRappel(params: {
  type: "j3" | "j0";
  nomEntreprise: string;
  planNom: string;
  expiresAt: string | null;
  subId: string;
}): { subject: string; html: string } {
  const lien = lienRenouvellement(params.subId);
  const echeance = dateFr(params.expiresAt);
  const nom = echapperHtml(params.nomEntreprise || "votre entreprise");
  const plan = echapperHtml(params.planNom);
  const j3 = params.type === "j3";

  const subject = j3
    ? `Votre abonnement Studio Agence ${plan} expire dans 3 jours — renouvelez en 1 clic`
    : `Votre abonnement Studio Agence ${plan} a expiré — réactivez vos agents`;

  const titre = j3
    ? `Votre abonnement ${plan} expire dans 3 jours`
    : `Votre abonnement ${plan} a expiré`;

  const corps = j3
    ? `Bonjour, l'abonnement <strong style="color:#F8FAFC;">${plan}</strong> de
       <strong style="color:#F8FAFC;">${nom}</strong> arrive à échéance le
       <strong style="color:#F8FAFC;">${echeance}</strong>. Sans renouvellement,
       vos agents seront mis en pause à cette date. Vos données (base de
       connaissances, leads, conversations) sont conservées.`
    : `Bonjour, l'abonnement <strong style="color:#F8FAFC;">${plan}</strong> de
       <strong style="color:#F8FAFC;">${nom}</strong> est arrivé à échéance le
       <strong style="color:#F8FAFC;">${echeance}</strong>. Vos agents sont
       désormais en pause ; vos données (base de connaissances, leads,
       conversations) sont conservées. Renouvelez pour les réactiver
       immédiatement.`;

  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#090D16;font-family:'Segoe UI',Arial,sans-serif;color:#E2E8F0;">
  <div style="max-width:600px;margin:0 auto;padding:34px 20px;">
    <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#F7D488;margin:0 0 20px 0;">e-booklive · Studio Agence</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 12px 0;color:#F8FAFC;">${titre}</h1>
    <p style="font-size:16px;line-height:1.7;color:#94A3B8;margin:0 0 22px 0;">${corps}</p>
    <p style="margin:0 0 26px 0;">${bouton(j3 ? "Renouveler mon abonnement" : "Réactiver mes agents", lien)}</p>
    <p style="font-size:14px;line-height:1.7;color:#94A3B8;margin:0 0 24px 0;">
      Ou rendez-vous sur <a href="${lien}" style="color:#F7D488;">${lien}</a>.
      Une question ? Répondez simplement à cet e-mail.
    </p>
    <p style="font-size:12px;color:#64748B;">© e-booklive — Studio Agence · ${SITE_URL}</p>
  </div>
</body></html>`;

  return { subject, html };
}

function egalConstant(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

interface Detail {
  type: "expiration" | "j3" | "j0";
  subscription_id: string;
  ok: boolean;
  agents_pauses?: number;
  email_id?: string;
  error?: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return erreur("Méthode non autorisée.", 405);
  }

  // Authentification cron : x-cron-key (mission) ou x-cron-secret (legacy).
  const fourni = req.headers.get("x-cron-key") ?? req.headers.get("x-cron-secret") ?? "";
  const attendus = [
    Deno.env.get("CRON_SECRET") ?? "",
    Deno.env.get("RESEARCH_API_KEY") ?? "",
  ].filter(Boolean);
  if (!attendus.length || !attendus.some((attendu) => egalConstant(fourni, attendu))) {
    return erreur("Non autorisé.", 401);
  }

  try {
    const admin = adminClient();
    const maintenant = Date.now();
    const maintenantIso = new Date(maintenant).toISOString();
    const dans3JoursIso = new Date(maintenant + 3 * JOUR_MS).toISOString();

    // Noms des forfaits (Starter/Business/Scale) pour les e-mails.
    const { data: plans } = await admin.from("pricing_plans").select("code,nom");
    const noms: Record<string, string> = { ...NOMS_FORFAITS };
    for (const p of (plans ?? []) as Array<{ code: string; nom: string }>) {
      if (p.code && p.nom) noms[p.code] = p.nom;
    }

    const details: Detail[] = [];
    let expires = 0;
    let pauses = 0;
    let rappelsJ3 = 0;
    let rappelsJ0 = 0;
    let echecs = 0;

    // ------------------------------------------------------------------
    //  (a) EXPIRATION + MISE EN PAUSE DES AGENTS
    // ------------------------------------------------------------------
    const { data: echus, error: erreurEchus } = await admin
      .from("subscriptions")
      .select("id,tenant_id,plan_id,billing,provider,expires_at,status")
      .eq("status", "active")
      .not("expires_at", "is", null)
      .lt("expires_at", maintenantIso);
    if (erreurEchus) throw new Error(`Lecture des abonnements échus impossible : ${erreurEchus.message}`);

    for (const sub of (echus ?? []) as SubscriptionAgence[]) {
      const { error: erreurExpiration } = await admin
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("id", sub.id)
        .eq("status", "active");
      if (erreurExpiration) {
        console.error("agence-subscription-cron : expiration impossible", sub.id, erreurExpiration.message);
        echecs++;
        details.push({ type: "expiration", subscription_id: sub.id, ok: false, error: erreurExpiration.message });
        continue;
      }
      expires++;

      // Ne mettre en pause que si le tenant n'a pas un autre abonnement actif.
      const { data: autresActifs } = await admin
        .from("subscriptions")
        .select("id")
        .eq("tenant_id", sub.tenant_id)
        .eq("status", "active")
        .gt("expires_at", maintenantIso)
        .limit(1);
      if ((autresActifs ?? []).length > 0) {
        details.push({ type: "expiration", subscription_id: sub.id, ok: true, agents_pauses: 0 });
        continue;
      }

      const agentsPauses = await mettreAgentsEnPauseAgence(admin, sub.tenant_id);
      pauses += agentsPauses;
      await admin
        .from("agence_tenants")
        .update({ statut: "suspendu" })
        .eq("id", sub.tenant_id);
      details.push({
        type: "expiration",
        subscription_id: sub.id,
        ok: true,
        agents_pauses: agentsPauses,
      });
    }

    // ------------------------------------------------------------------
    //  (b1) RAPPEL DU JOUR J : expires_at <= now, reminder_j0_sent=false
    // ------------------------------------------------------------------
    const { data: aEcheance, error: erreurJ0 } = await admin
      .from("subscriptions")
      .select("id,tenant_id,plan_id,billing,expires_at,status")
      .in("status", ["active", "expired"])
      .not("expires_at", "is", null)
      .lte("expires_at", maintenantIso)
      .eq("reminder_j0_sent", false);
    if (erreurJ0) throw new Error(`Lecture des abonnements à échéance impossible : ${erreurJ0.message}`);

    for (const sub of (aEcheance ?? []) as SubscriptionAgence[]) {
      // Claim atomique du flag (idempotence même en cas d'exécutions concurrentes).
      const { data: claim, error: erreurClaim } = await admin
        .from("subscriptions")
        .update({ reminder_j0_sent: true })
        .eq("id", sub.id)
        .eq("reminder_j0_sent", false)
        .in("status", ["active", "expired"])
        .select("id");
      if (erreurClaim || !claim?.length) continue;

      const { data: tenant } = await admin
        .from("agence_tenants")
        .select("nom_entreprise,email")
        .eq("id", sub.tenant_id)
        .maybeSingle();
      const email = String((tenant as { email?: string } | null)?.email ?? "").trim();
      if (!email) {
        await admin.from("subscriptions").update({ reminder_j0_sent: false }).eq("id", sub.id);
        echecs++;
        details.push({ type: "j0", subscription_id: sub.id, ok: false, error: "email du tenant manquant" });
        continue;
      }

      const message = emailRappel({
        type: "j0",
        nomEntreprise: String((tenant as { nom_entreprise?: string } | null)?.nom_entreprise ?? ""),
        planNom: noms[sub.plan_id] ?? sub.plan_id,
        expiresAt: sub.expires_at,
        subId: sub.id,
      });
      const envoi = await envoyerEmail({ to: email, subject: message.subject, html: message.html });
      if (!envoi.ok) {
        await admin.from("subscriptions").update({ reminder_j0_sent: false }).eq("id", sub.id);
        echecs++;
        details.push({
          type: "j0",
          subscription_id: sub.id,
          ok: false,
          error: envoi.error ?? "envoi Resend impossible",
        });
        continue;
      }
      rappelsJ0++;
      details.push({ type: "j0", subscription_id: sub.id, ok: true, email_id: envoi.id });
    }

    // ------------------------------------------------------------------
    //  (b2) RAPPEL J-3 : expires_at ∈ (now, now+3j], reminder_sent=false
    // ------------------------------------------------------------------
    const { data: bientot, error: erreurJ3 } = await admin
      .from("subscriptions")
      .select("id,tenant_id,plan_id,billing,expires_at,status")
      .eq("status", "active")
      .not("expires_at", "is", null)
      .gt("expires_at", maintenantIso)
      .lte("expires_at", dans3JoursIso)
      .eq("reminder_sent", false);
    if (erreurJ3) throw new Error(`Lecture des abonnements proches de l'échéance impossible : ${erreurJ3.message}`);

    for (const sub of (bientot ?? []) as SubscriptionAgence[]) {
      const { data: claim, error: erreurClaim } = await admin
        .from("subscriptions")
        .update({ reminder_sent: true })
        .eq("id", sub.id)
        .eq("reminder_sent", false)
        .eq("status", "active")
        .select("id");
      if (erreurClaim || !claim?.length) continue;

      const { data: tenant } = await admin
        .from("agence_tenants")
        .select("nom_entreprise,email")
        .eq("id", sub.tenant_id)
        .maybeSingle();
      const email = String((tenant as { email?: string } | null)?.email ?? "").trim();
      if (!email) {
        await admin.from("subscriptions").update({ reminder_sent: false }).eq("id", sub.id);
        echecs++;
        details.push({ type: "j3", subscription_id: sub.id, ok: false, error: "email du tenant manquant" });
        continue;
      }

      const message = emailRappel({
        type: "j3",
        nomEntreprise: String((tenant as { nom_entreprise?: string } | null)?.nom_entreprise ?? ""),
        planNom: noms[sub.plan_id] ?? sub.plan_id,
        expiresAt: sub.expires_at,
        subId: sub.id,
      });
      const envoi = await envoyerEmail({ to: email, subject: message.subject, html: message.html });
      if (!envoi.ok) {
        await admin.from("subscriptions").update({ reminder_sent: false }).eq("id", sub.id);
        echecs++;
        details.push({
          type: "j3",
          subscription_id: sub.id,
          ok: false,
          error: envoi.error ?? "envoi Resend impossible",
        });
        continue;
      }
      rappelsJ3++;
      details.push({ type: "j3", subscription_id: sub.id, ok: true, email_id: envoi.id });
    }

    return json({
      success: true,
      now: maintenantIso,
      expired: expires,
      agents_paused: pauses,
      reminders_j3: rappelsJ3,
      reminders_j0: rappelsJ0,
      failures: echecs,
      details,
    });
  } catch (e) {
    console.error("agence-subscription-cron :", e);
    return erreur(
      e instanceof Error ? e.message : "Traitement du cron impossible.",
      500,
    );
  }
});

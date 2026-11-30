// ============================================================================
//  LIVRAISON PAR EMAIL (Resend) — les liens du kit sont envoyés au client
//  après validation du paiement SasPay, et affichés sur la page de confirmation.
//  Aucun autre canal d'envoi automatique n'est utilisé.
// ============================================================================

import { SITE_URL, lienProduitBook, lienPromptsBook, lienSiteBook, formaterFcfa, lienAideWhatsApp, OFFRES, type TypeProduit } from "./config.ts";
import { formaterMontant } from "./pricing.ts";
import { type LiensKit } from "./kit-engine.ts";

export interface ResultatEnvoi {
  ok: boolean;
  id?: string;
  error?: string;
  canal: "email";
}

export interface PaiementEmail {
  provider?: string | null;
  montant?: number | null;
  devise?: string | null;
  montantFcfa?: number | null;
}

/** Ligne « Payé via YouCan Pay — 23 000 NGN » (ou montant FCFA de référence). */
function lignePaiement(paiement: PaiementEmail | undefined): string {
  if (!paiement) return "";
  const provider = (paiement.provider ?? "").toLowerCase();
  if (provider === "admin") {
    return "Mode live — démonstration administrateur (gratuit).";
  }
  const fournisseur = provider === "paddle"
    ? "Paddle"
    : provider === "youcan"
    ? "YouCan Pay"
    : "SasPay";
  if (paiement.montant && paiement.devise) {
    return `Payé via ${fournisseur} — ${formaterMontant(paiement.montant, paiement.devise)}.`;
  }
  if (paiement.montantFcfa) {
    return `Payé via ${fournisseur} — ${formaterFcfa(paiement.montantFcfa)}.`;
  }
  return "";
}

function echapperHtml(valeur: string): string {
  return (valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ----------------------------------------------------------------------------
//  RESEND
// ----------------------------------------------------------------------------

export async function envoyerEmail(params: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<ResultatEnvoi> {
  const cle = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("RESEND_FROM_EMAIL") ??
    "e-booklive <bonjour@e-booklive.offboard-hub.com>";

  if (!cle) {
    return { ok: false, canal: "email", error: "RESEND_API_KEY non configurée." };
  }
  if (!params.to) {
    return { ok: false, canal: "email", error: "Adresse email du client manquante." };
  }

  try {
    const reponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        reply_to: params.replyTo ?? Deno.env.get("SUPPORT_EMAIL") ?? undefined,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    const donnees = await reponse.json().catch(() => ({}));
    if (!reponse.ok) {
      return {
        ok: false,
        canal: "email",
        error: donnees?.message ?? `Resend a renvoyé HTTP ${reponse.status}`,
      };
    }
    return { ok: true, canal: "email", id: String(donnees?.id ?? "") };
  } catch (erreur) {
    return {
      ok: false,
      canal: "email",
      error: erreur instanceof Error ? erreur.message : String(erreur),
    };
  }
}

// ----------------------------------------------------------------------------
//  GABARITS D'EMAILS
// ----------------------------------------------------------------------------

export function emailLivraisonHtml(params: {
  prenom?: string | null;
  numeroCommande?: string | null;
  nomProjet: string;
  metierLabel: string;
  paysLabel: string;
  produit: TypeProduit;
  liens: LiensKit;
  paiement?: PaiementEmail;
}): string {
  const offre = OFFRES[params.produit];
  const paiement = lignePaiement(params.paiement);
  const prenom = params.prenom?.trim() ?? "";
  const numero = params.numeroCommande?.trim() ?? "";
  const bouton = (url: string, libelle: string, couleur: string) =>
    `<p style="margin:0 0 12px 0;"><a href="${url}" style="display:inline-block;background:${couleur};color:#14123A;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px;">${libelle}</a></p>`;

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#14123A;font-family:Arial,Helvetica,sans-serif;color:#F6EBD4;">
  <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
    <p style="font-size:20px;font-weight:800;color:#E8B04B;margin:0 0 18px 0;">🚀 e-booklive</p>
    ${numero ? `<p style="font-size:13px;color:#B9B4D6;margin:0 0 6px 0;">Commande</p>
    <p style="font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:.04em;margin:0 0 24px 0;">${echapperHtml(numero)}</p>` : ""}
    <h1 style="font-size:26px;line-height:1.2;margin:0 0 12px 0;">Merci${prenom ? ` ${echapperHtml(prenom)}` : ""}, votre kit est prêt</h1>
    <p style="font-size:16px;line-height:1.6;color:#B9B4D6;margin:0 0 20px 0;">
      Votre kit <strong style="color:#F6EBD4;">${echapperHtml(offre.titre)}</strong> pour le projet
      <strong style="color:#F6EBD4;">${echapperHtml(params.nomProjet)}</strong>
      (${echapperHtml(params.metierLabel)} — ${echapperHtml(params.paysLabel)}) vient d'être généré.
    </p>
    <div style="background:#111827;border:1px solid rgba(52,211,153,.3);border-radius:14px;padding:16px 18px;margin:0 0 20px 0;">
      <p style="margin:0;font-size:14px;line-height:1.8;color:#B9B4D6;">
        <strong style="color:#F6EBD4;">Récapitulatif</strong><br>
        ${echapperHtml(offre.titre)} · ${echapperHtml(params.metierLabel)} · ${echapperHtml(params.paysLabel)}
        ${paiement ? `<br>${echapperHtml(paiement)}` : ""}
      </p>
    </div>
    ${paiement ? `<p style="font-size:13px;line-height:1.6;color:#E8B04B;margin:0 0 20px 0;">${echapperHtml(paiement)}</p>` : ""}

    <div style="background:#1F1B55;border:1px solid rgba(232,176,75,0.35);border-radius:18px;padding:22px;margin-bottom:24px;">
      ${params.liens.livre ? bouton(params.liens.livre, "📘 Ouvrir mon livre stratégique", "#E8B04B") : ""}
      ${params.liens.prompts ? bouton(params.liens.prompts, "🤖 Ouvrir mes prompts IA", "#F3D38F") : ""}
      ${params.liens.sheet ? bouton(params.liens.sheet, "📊 Ouvrir mon tableau de gestion", "#B8643C") : ""}
    </div>

    <p style="font-size:14px;line-height:1.6;color:#B9B4D6;margin:0 0 8px 0;">
      Vos documents sont lisibles directement dans le navigateur et téléchargeables au format PDF.
    </p>
    <p style="font-size:14px;line-height:1.6;color:#B9B4D6;margin:0 0 24px 0;">
      Besoin d'aide ? <a href="${lienAideWhatsApp()}" style="color:#E8B04B;">Écrivez-nous sur WhatsApp</a>.
    </p>
    <p style="font-size:12px;color:#6F6A8A;">© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

export function emailBookHtml(params: {
  prenom?: string | null;
  numeroCommande?: string | null;
  nomProjet: string;
  metierLabel: string;
  paysLabel: string;
  offre: string;
  accessToken: string;
  produits: Array<{ type: "livre" | "prompts" | "sheet" | "site"; libelle: string }>;
  paiement?: PaiementEmail;
}): string {
  const prenom = params.prenom?.trim() ?? "";
  const numero = params.numeroCommande?.trim() ?? "";
  const paiement = lignePaiement(params.paiement);
  const bouton = (url: string, libelle: string) =>
    `<p style="margin:0 0 12px 0;"><a href="${url}" style="display:inline-block;background:#E8B04B;color:#14123A;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px;">${libelle}</a></p>`;

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#14123A;font-family:Arial,Helvetica,sans-serif;color:#F6EBD4;">
  <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
    <p style="font-size:20px;font-weight:800;color:#E8B04B;margin:0 0 18px 0;">🚀 e-booklive</p>
    ${numero ? `<p style="font-size:13px;color:#B9B4D6;margin:0 0 6px 0;">Commande</p>
    <p style="font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:.04em;margin:0 0 24px 0;">${echapperHtml(numero)}</p>` : ""}
    <h1 style="font-size:26px;line-height:1.2;margin:0 0 12px 0;">Merci${prenom ? ` ${echapperHtml(prenom)}` : ""}, vos produits sont prêts</h1>
    <p style="font-size:16px;line-height:1.6;color:#B9B4D6;margin:0 0 20px 0;">
      Votre commande <strong style="color:#F6EBD4;">${echapperHtml(params.offre)}</strong> pour le projet
      <strong style="color:#F6EBD4;">${echapperHtml(params.nomProjet)}</strong>
      (${echapperHtml(params.metierLabel)} — ${echapperHtml(params.paysLabel)}) est disponible.
    </p>
    <div style="background:#1F1B55;border:1px solid rgba(232,176,75,0.35);border-radius:18px;padding:22px;margin-bottom:24px;">
      ${params.produits.map((p) => {
        const url = p.type === "prompts"
          ? lienPromptsBook(params.accessToken)
          : p.type === "site"
          ? lienSiteBook(params.accessToken)
          : lienProduitBook(params.accessToken, p.type);
        return bouton(url, `📥 ${p.libelle}`);
      }).join("")}
      <p style="margin:4px 0 0 0;font-size:12px;color:#B9B4D6;">Chaque lien ouvre uniquement vos fichiers protégés.</p>
    </div>
    <p style="font-size:14px;line-height:1.6;color:#B9B4D6;margin:0 0 8px 0;">
      Vous pouvez aussi retrouver vos achats dans votre espace personnel avec le bouton ci-dessous.
    </p>
    ${bouton(`${SITE_URL.replace(/\/$/, "")}/mon-espace`, "Ouvrir mon espace")}
    <p style="font-size:14px;line-height:1.6;color:#B9B4D6;margin:0 0 24px 0;">
      Besoin d'aide ? <a href="${lienAideWhatsApp()}" style="color:#E8B04B;">Écrivez-nous sur WhatsApp</a>.
    </p>
    ${paiement ? `<p style="font-size:12px;line-height:1.6;color:#E8B04B;margin:0 0 12px 0;">${echapperHtml(paiement)}</p>` : ""}
    <p style="font-size:12px;color:#6F6A8A;">© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

export function emailBienvenueHtml(params: {
  email: string;
  prenom?: string;
  essai?: boolean;
}): string {
  const nom = params.prenom?.trim() ? ` ${echapperHtml(params.prenom.trim())}` : "";
  const estEssai = params.essai === true;
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#090D16;font-family:Arial,Helvetica,sans-serif;color:#F6EBD4;">
  <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
    <p style="font-size:20px;font-weight:800;color:#E8B04B;margin:0 0 24px 0;">🚀 e-booklive</p>
    <h1 style="font-size:26px;line-height:1.2;margin:0 0 12px 0;">${estEssai ? `Votre essai Studio Live est activé${nom} 🎬` : `Bienvenue${nom} 👋`}</h1>
    <p style="font-size:16px;line-height:1.7;color:#B9B4D6;">
      ${estEssai
        ? `Votre essai gratuit de <strong style="color:#F6EBD4;">3 jours</strong> est actif.
           Vous avez accès à la régie live, au co-animateur, à la salle et au chat IA
           (20 messages par jour). Aucune carte n'a été demandée et aucun prélèvement
           ne sera effectué à la fin de l'essai.`
        : `Voici ce que nous faisons, simplement : nous transformons votre métier en un
           <strong style="color:#F6EBD4;">kit business clés en main</strong> — livre stratégique
           et prompts IA + scripts WhatsApp — rédigé pour votre pays et votre activité,
           avec tous les montants en FCFA.`}
    </p>

    ${estEssai
      ? `<div style="background:#111827;border:1px solid rgba(52,211,153,.4);border-radius:18px;padding:20px 22px;margin:24px 0;">
           <p style="margin:0 0 8px 0;font-size:15px;color:#F6EBD4;"><strong>🎬 Votre essai en pratique</strong></p>
           <p style="margin:0;line-height:1.9;font-size:14px;color:#B9B4D6;">
             ✅ Régie live complète et salle Jitsi<br>
             ✅ Chat IA commercial : 20 messages / jour<br>
             ✅ Co-animateur par lien d'invitation<br>
             🔒 Livre Guide : disponible après l'abonnement à 10 USD / 30 jours
           </p>
         </div>
         <p style="margin:0 0 24px 0;">
           <a href="${SITE_URL}/studio-live" style="display:inline-block;background:#34D399;color:#06140F;font-weight:800;text-decoration:none;padding:14px 24px;border-radius:12px;">Ouvrir ma régie</a>
         </p>`
      : ""}

    <div style="background:#1F1B55;border:1px solid rgba(232,176,75,0.35);border-radius:18px;padding:20px 22px;margin:24px 0;">
      <p style="margin:0 0 10px 0;font-size:15px;color:#F6EBD4;"><strong>Nos offres</strong></p>
      <p style="margin:0;line-height:1.9;font-size:14px;color:#B9B4D6;">
        🤖 Prompts IA + scripts — ${formaterFcfa(OFFRES.prompt.prixFcfa)}<br>
        📘 Livre Stratégique 22 pages — ${formaterFcfa(OFFRES.livre.prixFcfa)}<br>
        💎 Pack Complet (livre + prompts) — ${formaterFcfa(OFFRES.pack.prixFcfa)}
      </p>
    </div>

    <p style="margin:0 0 12px 0;font-size:15px;color:#F6EBD4;"><strong>Vos 7 secteurs + Autre métier</strong></p>
    <p style="margin:0 0 24px 0;line-height:1.9;font-size:14px;color:#B9B4D6;">
      🛍️ E-commerce &amp; Mode · 🏠 Immobilier · 🍲 Restauration · 💅 Beauté &amp; Bien-être<br>
      🎬 Créateur de contenu · 🏪 Commerçants · 💼 Services B2B · ✍️ Autre métier
    </p>

    <div style="background:#1F1B55;border:1px solid rgba(52,211,153,0.35);border-radius:18px;padding:20px 22px;margin:24px 0;">
      <p style="margin:0 0 10px 0;font-size:15px;color:#F6EBD4;"><strong>🎬 Studio Live — 10 USD / 30 jours</strong></p>
      <p style="margin:0;line-height:1.7;font-size:14px;color:#B9B4D6;">
        La régie live complète : structure du direct, chat IA commercial, salle pour vos
        co-animateurs et votre Livre Guide Live personnalisé offert.
        <a href="${SITE_URL}/studio-live" style="color:#E8B04B;">Découvrir le Studio Live</a>
      </p>
    </div>

    <p style="margin:0 0 24px 0;">
      <a href="${SITE_URL}/boutique" style="display:inline-block;background:#E8B04B;color:#14123A;font-weight:800;text-decoration:none;padding:14px 24px;border-radius:12px;">Choisir mon kit</a>
    </p>

    <p style="font-size:14px;line-height:1.7;color:#B9B4D6;margin:0 0 8px 0;">
      Paiement mobile money ou carte via <strong style="color:#F6EBD4;">SasPay</strong> dans 23 pays,
      ou via <strong style="color:#F6EBD4;">YouCan Pay</strong> (MAD, EUR ou USD selon le pays) partout ailleurs.
      Les montants locaux sont
      indicatifs ; le prix facturé est recalculé côté serveur.
      Livraison immédiate par email après le paiement, et liens affichés directement à l'écran.
    </p>
    <p style="font-size:14px;line-height:1.7;color:#B9B4D6;margin:0 0 24px 0;">
      Pour toute question : <a href="${lienAideWhatsApp()}" style="color:#E8B04B;">notre WhatsApp</a>
      ou répondez simplement à cet email.
    </p>
    <p style="font-size:12px;color:#6F6A8A;">${estEssai ? "Vous recevez cet email car vous avez activé l'essai gratuit Studio Live." : "Vous recevez cet email car vous avez créé un compte sur e-booklive."}<br>© e-booklive — ${SITE_URL}</p>
  </div>
</body></html>`;
}

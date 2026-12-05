// ============================================================================
//  cv-africa-checkout — paiement SasPay du CV Africa.
//  Le retour SasPay est court ; les données sont stockées dans le bucket privé
//  `ebooks/orders/` et le CV est généré/envoyé après confirmation.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { SITE_URL, paysParCode, telephoneE164 } from "../_shared/config.ts";
import { arrondirPrix } from "../_shared/pricing.ts";
import { convertirDepuisXof } from "../_shared/countries.ts";
import { creerSessionCheckout } from "../_shared/saspay.ts";
import { clePubliqueYoucan, tokeniserYoucan } from "../_shared/youcan.ts";
import { deviseYoucan } from "../_shared/countries.ts";
import { lireEtatBoutiqueLive } from "../_shared/boutique-live.ts";
import { adminClient, estAdminUtilisateur, utilisateurCourant } from "../_shared/supabase.ts";

const PRIX: Record<string, number> = { cv: 2000, cv_lettre: 3000, pack: 4549 };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(corps.email ?? "").trim().toLowerCase().slice(0, 160);
    const prenom = String(corps.prenom ?? "").trim().slice(0, 50);
    const nom = String(corps.nom ?? "").trim().slice(0, 70);
    const poste = String(corps.poste ?? "").trim().slice(0, 120);
    const offre = corps.offre === "pack" ? "pack" : corps.offre === "cv_lettre" ? "cv_lettre" : "cv";
    const pays = paysParCode(String(corps.pays_code ?? ""));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Email invalide.");
    if (prenom.length < 2 || nom.length < 2) return erreur("Renseignez votre prénom et nom.");
    if (poste.length < 3) return erreur("Renseignez le poste visé.");
    if (!pays) return erreur("Choisissez votre pays.");
    const chiffres = String(corps.telephone ?? "").replace(/\D/g, "");
    if (chiffres.length < 6) return erreur("Renseignez un téléphone valide.");

    const prixXof = PRIX[offre] ?? 2000;
    const orderId = crypto.randomUUID();
    const utilisateur = await utilisateurCourant(req);
    const live = await lireEtatBoutiqueLive();
    const adminGratuit = live.actif && !!utilisateur && await estAdminUtilisateur(utilisateur);
    const payload = {
      orderId,
      produit: "cv-africa",
      offre,
      prixXof,
      email,
      prenom,
      nom,
      telephone: telephoneE164(pays.indicatif, chiffres),
      pays: pays.code,
      ville: String(corps.ville ?? "").slice(0, 100),
      poste,
      formation: String(corps.formation ?? "").slice(0, 800),
      experiences: String(corps.experiences ?? "").slice(0, 1600),
      parcours: String(corps.parcours ?? "").slice(0, 1200),
      photo_base64: String(corps.photo_base64 ?? "").slice(0, 4_000_000),
      competences: String(corps.competences ?? "").slice(0, 800),
      langues: String(corps.langues ?? "").slice(0, 300),
      qualites: String(corps.qualites ?? "").slice(0, 400),
      template: String(corps.template ?? "moderne"),
      adminGratuit,
      ts: Date.now(),
    };
    const admin = adminClient();
    const { error: stockage } = await admin.storage.from("ebooks").upload(
      `orders/${orderId}.json`,
      new Blob([JSON.stringify(payload)], { type: "application/json" }),
      { contentType: "application/json", upsert: true },
    );
    if (stockage) throw new Error(`Stockage commande : ${stockage.message}`);

    const base = SITE_URL.replace(/\/$/, "");
    const retour = `${base}/ebook-africa/cv/merci?order=${encodeURIComponent(orderId)}`;

    if (adminGratuit) {
      return json({
        success: true,
        admin_gratuit: true,
        order_id: orderId,
        checkout_url: retour,
        montant: 0,
        devise: "XOF",
        offre,
      });
    }

    if (pays.route !== "saspay") {
      const devise = deviseYoucan(pays.code);
      const montant = arrondirPrix(convertirDepuisXof(prixXof, devise) * 1.2, devise);
      const tokenPaiement = await tokeniserYoucan({
        montant,
        devise,
        orderId,
        successUrl: retour,
        errorUrl: `${base}/ebook-africa/cv?paiement=erreur`,
      });
      return json({
        success: true,
        admin_gratuit: false,
        order_id: orderId,
        checkout_url: `${base}/youcanpay.html?token=${encodeURIComponent(tokenPaiement.tokenId)}` +
          `&key=${encodeURIComponent(clePubliqueYoucan())}&order=${encodeURIComponent(orderId)}`,
        montant,
        devise,
        offre,
        fournisseur: "youcan",
      });
    }

    const montant = ["XOF", "XAF"].includes(pays.devise)
      ? prixXof
      : arrondirPrix(convertirDepuisXof(prixXof, pays.devise), pays.devise);
    const session = await creerSessionCheckout({
      montant,
      devise: pays.devise,
      description: offre === "pack"
        ? "CV Africa — CV + lettre + entretien"
        : offre === "cv_lettre"
        ? "CV Africa — CV + lettre"
        : "CV Africa — CV seul",
      email,
      nom: `${prenom} ${nom}`.trim(),
      telephone: telephoneE164(pays.indicatif, chiffres),
      pays: pays.code,
      returnUrl: retour,
      metadata: { order_id: orderId, offre, produit: "cv-africa" },
    });

    return json({
      success: true,
      admin_gratuit: false,
      order_id: orderId,
      checkout_url: session.checkoutUrl,
      montant,
      devise: pays.devise,
      offre,
    });
  } catch (e) {
    console.error("cv-africa-checkout :", e);
    return erreur(`Paiement CV indisponible : ${e instanceof Error ? e.message : String(e)}`, 502);
  }
});

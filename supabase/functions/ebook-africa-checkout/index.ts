// ============================================================================
//  ebook-africa-checkout — livre Objectif Entretien (1 000 FCFA) via SasPay.
//  Mode live : remise. Admin pendant live : livraison gratuite.
//  Le retour SasPay ne contient qu'un identifiant court ; les données sont
//  stockées dans le bucket privé `ebooks/orders/`.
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

const PRIX_XOF = 1000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const corps = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(corps.email ?? "").trim().toLowerCase().slice(0, 160);
    const prenom = String(corps.prenom ?? "").trim().slice(0, 50);
    const nom = String(corps.nom ?? "").trim().slice(0, 70);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Email invalide.");
    if (prenom.length < 2) return erreur("Renseignez votre prénom.");
    const pays = paysParCode(String(corps.pays_code ?? ""));
    if (!pays) return erreur("Choisissez votre pays.");
    const chiffres = String(corps.telephone ?? "").replace(/\D/g, "");
    if (pays.code !== "MA" && chiffres.length < 6) return erreur("Renseignez un téléphone valide.");

    const live = await lireEtatBoutiqueLive();
    const prixXof = live.actif ? Math.round(PRIX_XOF * (100 - live.remisePct) / 100) : PRIX_XOF;
    const orderId = crypto.randomUUID();
    const utilisateur = await utilisateurCourant(req);
    const adminGratuit = live.actif && !!utilisateur && await estAdminUtilisateur(utilisateur);
    const payload = {
      orderId,
      produit: "objectif-entretien-48h",
      email,
      prenom,
      nom,
      telephone: telephoneE164(pays.indicatif, chiffres),
      pays: pays.code,
      prixXof,
      adminGratuit,
      ts: Date.now(),
    };

    const admin = adminClient();
    const { error: erreurStockage } = await admin.storage.from("ebooks").upload(
      `orders/${orderId}.json`,
      new Blob([JSON.stringify(payload)], { type: "application/json" }),
      { contentType: "application/json", upsert: true },
    );
    if (erreurStockage) throw new Error(`Stockage commande : ${erreurStockage.message}`);

    const base = SITE_URL.replace(/\/$/, "");
    const retour = `${base}/ebook-africa/merci?order=${encodeURIComponent(orderId)}`;

    if (adminGratuit) {
      return json({
        success: true,
        admin_gratuit: true,
        order_id: orderId,
        checkout_url: retour,
        montant: 0,
        devise: "XOF",
      });
    }

    // Maroc et reste du monde : YouCan Pay (MAD au Maroc, USD ailleurs).
    // Les pays SasPay gardent leur devise locale ; hors SasPay, petite marge
    // de 20 % pour couvrir la conversion et les frais internationaux.
    if (pays.route !== "saspay") {
      const devise = deviseYoucan(pays.code);
      const montant = arrondirPrix(convertirDepuisXof(prixXof, devise) * 1.2, devise);
      const tokenPaiement = await tokeniserYoucan({
        montant,
        devise,
        orderId,
        successUrl: retour,
        errorUrl: `${base}/ebook-africa?paiement=erreur`,
      });
      return json({
        success: true,
        admin_gratuit: false,
        order_id: orderId,
        checkout_url: `${base}/youcanpay.html?token=${encodeURIComponent(tokenPaiement.tokenId)}` +
          `&key=${encodeURIComponent(clePubliqueYoucan())}&order=${encodeURIComponent(orderId)}`,
        montant,
        devise,
        fournisseur: "youcan",
      });
    }

    const montant = arrondirPrix(convertirDepuisXof(prixXof, pays.devise), pays.devise);
    const session = await creerSessionCheckout({
      montant,
      devise: pays.devise,
      description: "Ebook Africa — Objectif Entretien",
      email,
      nom: `${prenom} ${nom}`.trim(),
      telephone: telephoneE164(pays.indicatif, chiffres),
      pays: pays.code,
      returnUrl: retour,
      metadata: { order_id: orderId, produit: "objectif-entretien-48h" },
    });

    return json({
      success: true,
      admin_gratuit: false,
      order_id: orderId,
      checkout_url: session.checkoutUrl,
      montant,
      devise: pays.devise,
    });
  } catch (e) {
    console.error("ebook-africa-checkout :", e);
    return erreur(`Paiement indisponible : ${e instanceof Error ? e.message : String(e)}`, 502);
  }
});

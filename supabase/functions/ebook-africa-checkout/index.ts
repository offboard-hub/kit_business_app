// ============================================================================
//  ebook-africa-checkout — livre Objectif Entretien (1 000 FCFA) via SasPay.
//  Mode live : remise. Admin pendant live : livraison gratuite.
//  Le retour SasPay ne contient qu'un identifiant court ; les données sont
//  stockées dans le bucket privé `ebooks/orders/`.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { SITE_URL, paysParCode, telephoneE164 } from "../_shared/config.ts";
import {
  montantFixeYoucan,
  montantSasPayEbookEntretien,
} from "../_shared/pricing.ts";
import { creerSessionCheckout } from "../_shared/saspay.ts";
import { clePubliqueYoucan, tokeniserYoucan } from "../_shared/youcan.ts";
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
    // Remise Mode Live réservée au Pack Complet : Ebook Africa garde 1 000 FCFA.
  const prixXof = PRIX_XOF;
    const orderId = crypto.randomUUID();
    const utilisateur = await utilisateurCourant(req);
    const adminGratuit = !!utilisateur && await estAdminUtilisateur(utilisateur);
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

    // Maroc et reste du monde : YouCan Pay à prix fixe — 19 MAD, 2,90 EUR
    // (zone euro) ou 2,90 USD (ailleurs). Les pays SasPay gardent leur devise
    // locale et le montant FCFA inchangé (1 000 FCFA en XOF/XAF).
    if (pays.route !== "saspay") {
      const tarif = montantFixeYoucan("ebook_entretien", pays.code);
      const tokenPaiement = await tokeniserYoucan({
        montant: tarif.montant,
        devise: tarif.devise,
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
        montant: tarif.montant,
        devise: tarif.devise,
        montant_indicatif: tarif.montantIndicatif,
        devise_indicative: tarif.deviseIndicative,
        fournisseur: "youcan",
      });
    }

    // Pays SasPay : montant FCFA inchangé (1 000 FCFA en XOF/XAF), converti
    // dans la devise locale pour les autres pays SasPay.
    const tarifSasPay = montantSasPayEbookEntretien(pays.code);
    const montant = tarifSasPay.montant;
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

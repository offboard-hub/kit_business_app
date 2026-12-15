// ============================================================================
//  create-youcan-checkout — commande e-book + token de paiement YouCan Pay.
//  Le prix et la devise sont calculés côté serveur ; le privé reste serveur.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import {
  OFFRES,
  SITE_URL,
  estOffreEnVente,
  kitParCode,
  offreBook,
  paysParCode,
  telephoneE164,
  type TypeProduit,
} from "../_shared/config.ts";
import { DUREE_STUDIO_JOURS, type TypeAchat } from "../_shared/pricing.ts";
import {
  estTypeProduit,
  libelleOffre,
  montantYoucan,
  prixEffectifXof,
  prixReferenceXof,
} from "../_shared/pricing.ts";
import { adminClient, estAdminUtilisateur, utilisateurCourant } from "../_shared/supabase.ts";
import { enArrierePlan } from "../_shared/background.ts";
import { lireEtatBoutiqueLive } from "../_shared/boutique-live.ts";
import { livrerBookOrder } from "../_shared/book-delivery.ts";
import { clePubliqueYoucan, environnementYoucan, tokeniserYoucan } from "../_shared/youcan.ts";

interface CorpsRequete {
  metier_code?: string;
  metier_label?: string;
  prenom?: string;
  nom_projet?: string;
  pays_code?: string;
  whatsapp?: string;
  precisions?: string;
  cas?: string;
  probleme?: string;
  email?: string;
  produit_type?: string;
  kind?: string;
}

function nettoyer(valeur: unknown, max: number): string {
  return String(valeur ?? "").trim().slice(0, max);
}

function emailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  let orderId: string | null = null;

  try {
    const corps = (await req.json().catch(() => ({}))) as CorpsRequete;
    const kind: TypeAchat = nettoyer(corps.kind, 10).toLowerCase() === "studio" ? "studio" : "kit";
    const pays = paysParCode(nettoyer(corps.pays_code, 2));
    if (!pays) return erreur("Choisissez votre pays dans la liste.");
    if (pays.route === "saspay") {
      return erreur("Ce pays est facturé via SasPay. Rechargez la page pour utiliser le bon paiement.", 400);
    }

    const codeMetier = nettoyer(corps.metier_code, 40).toLowerCase();
    const metier = kitParCode(codeMetier);
    if (!metier) return erreur("Choisissez un secteur valide.");
    const labelSaisi = nettoyer(corps.metier_label, 80);
    if (codeMetier === "autre" && labelSaisi.length < 8) {
      return erreur("Décrivez précisément votre métier (8 caractères minimum).");
    }
    const metierLabel = labelSaisi.length >= 2 ? labelSaisi : metier.label;

    const prenom = nettoyer(corps.prenom, 60);
    if (kind === "kit" && prenom.length < 2) return erreur("Renseignez votre prénom (2 caractères minimum).");

    const cas = nettoyer(corps.cas, 30) === "activite_existante"
      ? "activite_existante"
      : "lancement";
    const probleme = nettoyer(corps.probleme, 1000);

    const nomProjet = nettoyer(corps.nom_projet, 120);
    if (nomProjet.length < 3) return erreur("Renseignez le nom de votre projet.");

    const whatsappChiffres = nettoyer(corps.whatsapp, 20).replace(/\D/g, "");
    if (whatsappChiffres.length < 6) return erreur("Renseignez un numéro WhatsApp valide.");
    const telephone = telephoneE164(pays.indicatif, whatsappChiffres);

    const email = nettoyer(corps.email, 160).toLowerCase();
    if (!emailValide(email)) return erreur("Renseignez un email valide.");

    // ------------------------------------------------------------------
    //  STUDIO LIVE — Pass 30 jours (10 USD, paiement unique YouCan)
    // ------------------------------------------------------------------
    if (kind === "studio") {
      const admin = adminClient();
      const utilisateur = await utilisateurCourant(req);
      const tarif = montantYoucan("studio", null, pays.code);
      const referenceXof = prixReferenceXof("studio", null);
      const base = SITE_URL.replace(/\/$/, "");

      const { data: abonnement, error: erreurAbo } = await admin
        .from("studio_subscriptions")
        .insert({
          user_id: utilisateur?.id ?? null,
          email,
          nom_activite: nomProjet,
          metier_code: metier.code,
          metier_label: metierLabel,
          pays_code: pays.code,
          pays_label: pays.nom,
          devise: tarif.devise,
          montant_local: tarif.montant,
          montant_usd: 10,
          provider: "youcan",
          status: "EN_ATTENTE",
          guide_status: "EN_ATTENTE",
        })
        .select("id")
        .single();
      if (erreurAbo || !abonnement) {
        throw new Error(`CrÃ©ation de l'abonnement Studio impossible : ${erreurAbo?.message ?? "inconnu"}`);
      }
      const subscriptionId = String(abonnement.id);
      const token = await tokeniserYoucan({
        montant: tarif.montant,
        devise: tarif.devise,
        orderId: subscriptionId,
        successUrl: `${base}/studio-live?abonnement=${encodeURIComponent(subscriptionId)}&youcan=1`,
        errorUrl: `${base}/studio-live?abonnement=${encodeURIComponent(subscriptionId)}&youcan=0`,
      });
      const { error: erreurToken } = await admin
        .from("studio_subscriptions")
        .update({ youcan_token_id: token.tokenId })
        .eq("id", subscriptionId);
      if (erreurToken) throw new Error("Impossible d'enregistrer le token YouCan Pay.");

      return json({
        success: true,
        provider: "youcan",
        kind: "studio",
        order_id: null,
        subscription_id: subscriptionId,
        transaction_id: token.transactionId ?? "",
        token_id: token.tokenId,
        public_key: clePubliqueYoucan(),
        checkout_url: `${base}/youcanpay.html?token=${encodeURIComponent(token.tokenId)}` +
          `&key=${encodeURIComponent(clePubliqueYoucan())}&order=${encodeURIComponent(subscriptionId)}`,
        environment: environnementYoucan(),
        montant: tarif.montant,
        devise: tarif.devise,
        montant_indicatif: tarif.montantIndicatif,
        devise_indicative: tarif.deviseIndicative,
        montant_fcfa: referenceXof,
        offre: libelleOffre("studio"),
        metier: metierLabel,
        pays: pays.nom,
        duree_jours: DUREE_STUDIO_JOURS,
      });
    }

    const typeBrut = nettoyer(corps.produit_type, 20).toLowerCase();
    if (!estTypeProduit(typeBrut)) return erreur("Choisissez une offre valide.");
    if (!estOffreEnVente(typeBrut)) {
      return erreur("Cette offre n'est plus disponible. Rechargez La Boutique.", 400);
    }
    const produit = typeBrut as TypeProduit;

    const live = await lireEtatBoutiqueLive();
    const prixXofEffectif = live.actif
      ? prixEffectifXof(produit, live.remisePct)
      : undefined;
    const tarif = montantYoucan("kit", produit, pays.code, prixXofEffectif);
    const referenceXof = prixXofEffectif ?? prixReferenceXof("kit", produit);
    const admin = adminClient();
    const utilisateur = await utilisateurCourant(req);

    // ------------------------------------------------------------------
    // MODE LIVE — ACHAT DE DÉMONSTRATION ADMINISTRATEUR (gratuit)
    // ------------------------------------------------------------------
    if (live.actif && utilisateur && await estAdminUtilisateur(utilisateur)) {
      const offre = OFFRES[produit];
      const now = new Date().toISOString();
      const { data: commandeDemo, error: erreurDemo } = await admin
        .from("orders")
        .insert({
          user_id: utilisateur.id,
          email,
          prenom,
          nom_projet: nomProjet,
          metier_code: metier.code,
          metier_label: metierLabel,
          produit_type: produit,
          montant_fcfa: referenceXof,
          devise: "XOF",
          montant_local: 0,
          devise_locale: "XOF",
          pays_code: pays.code,
          pays_label: pays.nom,
          indicatif: pays.indicatif,
          whatsapp: telephone,
          precisions: nettoyer(corps.precisions, 1000) || null,
          statut: "PAYE",
          provider: "admin",
          kind: "kit",
          paid_at: now,
        })
        .select("id")
        .single();
      if (erreurDemo || !commandeDemo) {
        throw new Error(`Création de la démonstration impossible : ${erreurDemo?.message ?? "inconnu"}`);
      }

      const { error: erreurBookDemo } = await admin.from("book_orders").insert({
        order_id: commandeDemo.id,
        user_id: utilisateur.id,
        email,
        prenom,
        nom_projet: nomProjet,
        metier_code: metier.code,
        metier_label: metierLabel,
        activite: labelSaisi || metierLabel,
        description: nettoyer(corps.precisions, 1000) || null,
        cas,
        probleme: probleme || null,
        pays_code: pays.code,
        pays_label: pays.nom,
        devise: "XOF",
        montant_fcfa: referenceXof,
        montant_local: 0,
        offre: offreBook(produit),
        statut: "PAYE",
        paid_at: now,
      });
      if (erreurBookDemo) {
        throw new Error("Impossible d'enregistrer la démonstration.");
      }

      enArrierePlan(livrerBookOrder(String(commandeDemo.id)));

      return json({
        success: true,
        provider: "admin",
        kind: "kit",
        book: true,
        demo: true,
        order_id: commandeDemo.id,
        subscription_id: null,
        transaction_id: "",
        token_id: "",
        public_key: "",
        checkout_url: "",
        environment: "production",
        montant: 0,
        devise: "XOF",
        montant_indicatif: null,
        devise_indicative: null,
        montant_fcfa: referenceXof,
        offre: offre.titre,
        metier: metierLabel,
        pays: pays.nom,
        duree_jours: 0,
      });
    }

    const { data: commande, error: erreurInsertion } = await admin
      .from("orders")
      .insert({
        user_id: utilisateur?.id ?? null,
        email,
        prenom,
        nom_projet: nomProjet,
        metier_code: metier.code,
        metier_label: metierLabel,
        produit_type: produit,
        montant_fcfa: referenceXof,
        devise: "XOF",
        pays_code: pays.code,
        pays_label: pays.nom,
        indicatif: pays.indicatif,
        whatsapp: telephone,
        precisions: nettoyer(corps.precisions, 1000) || null,
        statut: "EN_ATTENTE",
        provider: "youcan",
        kind: "kit",
        montant_local: tarif.montant,
        devise_locale: tarif.devise,
      })
      .select("id")
      .single();

    if (erreurInsertion || !commande) {
      console.error("create-youcan-checkout : insertion commande", erreurInsertion);
      return erreur("Impossible de créer la commande.", 500);
    }
    orderId = String(commande.id);

    const { error: erreurBook } = await admin.from("book_orders").insert({
      order_id: orderId,
      user_id: utilisateur?.id ?? null,
      email,
      prenom,
      nom_projet: nomProjet,
      metier_code: metier.code,
      metier_label: metierLabel,
      activite: labelSaisi || metierLabel,
      description: nettoyer(corps.precisions, 1000) || null,
      cas,
      probleme: probleme || null,
      pays_code: pays.code,
      pays_label: pays.nom,
      devise: tarif.devise,
      montant_fcfa: referenceXof,
      montant_local: tarif.montant,
      offre: offreBook(produit),
      statut: "EN_ATTENTE",
    });
    if (erreurBook) throw new Error("Impossible d'enregistrer la commande du livre.");

    const base = SITE_URL.replace(/\/$/, "");
    const token = await tokeniserYoucan({
      montant: tarif.montant,
      devise: tarif.devise,
      orderId,
      successUrl: `${base}/mon-espace?commande=${encodeURIComponent(orderId)}&youcan=1`,
      errorUrl: `${base}/mon-espace?commande=${encodeURIComponent(orderId)}&youcan=0`,
    });

    const { error: erreurToken } = await admin
      .from("orders")
      .update({ youcan_token_id: token.tokenId })
      .eq("id", orderId);
    if (erreurToken) throw new Error("Impossible d'enregistrer le token YouCan Pay.");

    const checkoutUrl = `${base}/youcanpay.html?token=${encodeURIComponent(token.tokenId)}` +
      `&key=${encodeURIComponent(clePubliqueYoucan())}&order=${encodeURIComponent(orderId)}`;

    return json({
      success: true,
      provider: "youcan",
      kind: "kit",
      book: true,
      order_id: orderId,
      subscription_id: null,
      transaction_id: token.transactionId ?? "",
      token_id: token.tokenId,
      public_key: clePubliqueYoucan(),
      checkout_url: checkoutUrl,
      environment: environnementYoucan(),
      montant: tarif.montant,
      devise: tarif.devise,
      montant_indicatif: tarif.montantIndicatif,
      devise_indicative: tarif.deviseIndicative,
      montant_fcfa: referenceXof,
      offre: libelleOffre(produit),
      metier: metierLabel,
      pays: pays.nom,
      duree_jours: 0,
    });
  } catch (erreurInterne) {
    const message = erreurInterne instanceof Error ? erreurInterne.message : String(erreurInterne);
    console.error("create-youcan-checkout :", message);
    if (orderId) {
      await adminClient().from("orders").update({ statut: "ECHEC" }).eq("id", orderId);
    }
    return erreur(message || "Paiement YouCan Pay indisponible.", 502);
  }
});

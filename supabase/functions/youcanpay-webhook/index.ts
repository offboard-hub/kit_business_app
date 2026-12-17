// ============================================================================
//  youcanpay-webhook — confirmation serveur des paiements YouCan Pay.
//  Signature : HMAC-SHA256(raw body, clé privée YouCan), header
//  X-YOUCANPAY-SIGNATURE. On ne fait confiance qu'après vérification.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerCommande, livrerCommande } from "../_shared/fulfillment.ts";
import { chargerBookOrderParOrder, livrerBookOrder } from "../_shared/book-delivery.ts";
import {
  activerAbonnementStudio,
  chargerAbonnement,
  type StudioAbonnement,
} from "../_shared/studio.ts";
import { clePriveeYoucan, environnementYoucan } from "../_shared/youcan.ts";
import {
  activerSubscriptionAgence,
  chargerSubscriptionAgence,
  verifierMontantYoucan,
} from "../_shared/agence-subscriptions.ts";
import { DEVISES_ENTIERES } from "../_shared/countries.ts";
import { chargerPaiementDevis, confirmerPaiementDevis } from "../_shared/devis.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENEMENTS_PAYES = new Set(["transaction.paid"]);
const EVENEMENTS_ECHEC = new Set(["transaction.failed", "transaction.canceled", "transaction.declined"]);

async function signatureValide(corps: string, signature: string | null): Promise<boolean> {
  if (!signature) return false;
  const cle = clePriveeYoucan();
  const encodeur = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encodeur.encode(cle),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const attendu = new Uint8Array(
    await crypto.subtle.sign("HMAC", cryptoKey, encodeur.encode(corps)),
  );
  const hexAttendu = Array.from(attendu).map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hexAttendu.length !== signature.length) return false;
  let difference = 0;
  for (let i = 0; i < hexAttendu.length; i++) {
    difference |= hexAttendu.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return difference === 0;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  const corpsBrut = await req.text();
  const signature = req.headers.get("x-youcanpay-signature") ?? req.headers.get("X-YOUCANPAY-SIGNATURE");
  if (!(await signatureValide(corpsBrut, signature))) {
    return erreur("Signature YouCan Pay invalide.", 401);
  }

  let evenement: Record<string, unknown>;
  try {
    evenement = JSON.parse(corpsBrut) as Record<string, unknown>;
  } catch {
    return erreur("Corps JSON invalide.", 400);
  }

  const nom = String(evenement.event_name ?? "");
  const paye = EVENEMENTS_PAYES.has(nom);
  const echec = EVENEMENTS_ECHEC.has(nom);
  if (!paye && !echec) return json({ received: true, ignored: nom || "événement inconnu" });

  if (Boolean(evenement.sandbox) !== (environnementYoucan() === "sandbox")) {
    return erreur("Environnement YouCan Pay incohérent avec le webhook.", 400);
  }

  const payload = (evenement.payload ?? {}) as Record<string, unknown>;
  const transaction = (payload.transaction ?? {}) as Record<string, unknown>;
  const orderId = String(transaction.order_id ?? "");
  if (!UUID.test(orderId)) return erreur("Commande YouCan Pay invalide.", 400);

  try {
    const admin = adminClient();
    const commande = await chargerCommande(orderId);
    if (!commande) {
      // Le même webhook confirme aussi les Pass Studio Live (abonnement).
      // `studio_subscriptions` a été archivée (legacy_studio_subscriptions) par
      // la migration 03100 : on tolère son absence pour ne pas bloquer les
      // abonnements Studio Agence ni les commandes.
      let abonnement: StudioAbonnement | null = null;
      try {
        abonnement = await chargerAbonnement(orderId);
      } catch (e) {
        console.warn(
          "youcanpay-webhook : Studio Live (studio_subscriptions) indisponible :",
          e instanceof Error ? e.message : e,
        );
      }
      if (abonnement && abonnement.provider === "youcan") {
      if (echec) {
        await admin
          .from("studio_subscriptions")
          .update({ status: "ECHEC" })
          .eq("id", orderId)
          .in("status", ["EN_ATTENTE"]);
        return json({ received: true, statut: "ECHEC", studio: true });
      }
      const attendu = Number(abonnement.montant_local ?? 0);
      const deviseAttendue = String(abonnement.devise ?? "").toUpperCase();
      const baseAmount = Number(transaction.base_amount ?? transaction.baseAmount ?? NaN);
      const baseDevise = String(transaction.base_currency ?? transaction.baseCurrency ?? "").toUpperCase();
      const montantCentimes = Number(transaction.amount);
      const devise = String(transaction.currency ?? "").toUpperCase();
      let montantRecu = NaN;
      let deviseRecue = "";
      if (Number.isFinite(baseAmount) && baseAmount > 0 && baseDevise) {
        montantRecu = Math.abs(baseAmount - attendu) <= Math.abs(baseAmount / 100 - attendu)
          ? baseAmount
          : baseAmount / 100;
        deviseRecue = baseDevise;
      } else if (Number.isFinite(montantCentimes) && devise) {
        montantRecu = montantCentimes / 100;
        deviseRecue = devise;
      }
      if (
        Number.isFinite(montantRecu) && deviseRecue === deviseAttendue && attendu > 0 &&
        montantRecu + (DEVISES_ENTIERES.has(deviseAttendue) ? 1 : 0.02) < attendu
      ) {
        return erreur("Montant YouCan Pay incohérent avec l'abonnement Studio.", 400);
      }
      const transactionId = String(transaction.id ?? "");
      await admin
        .from("studio_subscriptions")
        .update({
          youcan_transaction_id: transactionId || null,
          status: "PAYE",
          paid_at: new Date().toISOString(),
        })
        .eq("id", abonnement.id)
        .in("status", ["EN_ATTENTE", "ECHEC"]);
      const activation = await activerAbonnementStudio(abonnement.id, { attendreGuide: false });
      return json({
        received: true,
        paid: true,
        studio: true,
        subscription_id: abonnement.id,
        status: activation.abonnement.status,
      });
      }

      // ------------------------------------------------------------------
      //  Abonnement Studio Agence (table `subscriptions`) — même webhook.
      //  Reconnu quand la commande kit n'existe pas ; montant/devise vérifiés.
      // ------------------------------------------------------------------
      const abonnementAgence = await chargerSubscriptionAgence(admin, orderId);
      if (abonnementAgence) {
        if (abonnementAgence.provider !== "youcan") {
          return erreur("Cet abonnement n'a pas été payé via YouCan Pay.", 409);
        }
        if (echec) {
          // Ne jamais écraser un abonnement déjà actif.
          await admin
            .from("subscriptions")
            .update({ status: "failed" })
            .eq("id", abonnementAgence.id)
            .eq("status", "pending");
          return json({
            received: true,
            statut: "ECHEC",
            agence: true,
            subscription_id: abonnementAgence.id,
          });
        }
        if (
          abonnementAgence.status === "active" && abonnementAgence.expires_at &&
          new Date(abonnementAgence.expires_at).getTime() > Date.now()
        ) {
          return json({
            received: true,
            paid: true,
            already_active: true,
            agence: true,
            subscription_id: abonnementAgence.id,
            expires_at: abonnementAgence.expires_at,
          });
        }
        const controle = verifierMontantYoucan(
          transaction,
          Number(abonnementAgence.montant ?? 0),
          String(abonnementAgence.devise ?? ""),
        );
        if (!controle.ok) {
          console.error("youcanpay-webhook : montant abonnement Studio Agence incohérent", {
            subscription: orderId,
            attendu: abonnementAgence.montant,
            deviseAttendue: abonnementAgence.devise,
            recu: controle.montant,
            deviseRecue: controle.devise,
            raison: controle.raison,
          });
          return erreur("Montant YouCan Pay incohérent avec l'abonnement Studio Agence.", 400);
        }
        const transactionId = String(transaction.id ?? "");
        const activationAgence = await activerSubscriptionAgence(admin, abonnementAgence, {
          paymentRef: transactionId || null,
        });
        if (!activationAgence.ok) {
          return erreur("Activation de l'abonnement Studio Agence impossible.", 500);
        }
        return json({
          received: true,
          paid: true,
          agence: true,
          subscription_id: abonnementAgence.id,
          status: "active",
          expires_at: activationAgence.expiresAt,
          already_active: activationAgence.dejaActive === true,
        });
      }

      // ------------------------------------------------------------------
      //  Paiement de DEVIS (étape 6) — reconnu par quote_payments.id = order_id.
      //  Branch isolée : ne modifie ni les commandes ni les abonnements.
      // ------------------------------------------------------------------
      const paiementDevis = await chargerPaiementDevis(admin, orderId);
      if (paiementDevis) {
        if (paiementDevis.passerelle !== "youcan") {
          return erreur("Ce paiement de devis n'a pas été initié via YouCan Pay.", 409);
        }
        if (echec) {
          await admin.from("quote_payments").update({ statut: "failed" }).eq("id", paiementDevis.id).eq("statut", "pending");
          return json({ received: true, statut: "ECHEC", devis: true, payment_id: paiementDevis.id });
        }
        const controleDevis = verifierMontantYoucan(transaction, Number(paiementDevis.montant), String(paiementDevis.devise));
        if (!controleDevis.ok) {
          console.error("youcanpay-webhook : montant devis incohérent", { payment: paiementDevis.id, attendu: paiementDevis.montant, recu: controleDevis.montant, raison: controleDevis.raison });
          return erreur("Montant YouCan Pay incohérent avec le devis.", 400);
        }
        const txDevis = String(transaction.id ?? "");
        const confirmation = await confirmerPaiementDevis(admin, paiementDevis.id, { providerRef: txDevis || null });
        if (!confirmation.ok) {
          console.error("youcanpay-webhook : confirmation devis", confirmation.error);
          return erreur("Confirmation du paiement de devis impossible.", 500);
        }
        return json({ received: true, paid: true, devis: true, ...confirmation });
      }

      return erreur("Commande introuvable.", 404);
    }
    if (commande.provider !== "youcan") {
      return erreur("Cette commande n'a pas été payée via YouCan Pay.", 409);
    }
    if (commande.statut === "LIVRE") {
      return json({ received: true, already_fulfilled: true });
    }

    if (echec) {
      // Ne jamais écraser un paiement déjà réussi ou une livraison en cours.
      await admin
        .from("orders")
        .update({ statut: "ECHEC" })
        .eq("id", orderId)
        .in("statut", ["EN_ATTENTE"]);
      const bookEchec = await chargerBookOrderParOrder(orderId);
      if (bookEchec) {
        await admin
          .from("book_orders")
          .update({ statut: "ECHEC" })
          .eq("id", bookEchec.id)
          .in("statut", ["EN_ATTENTE"]);
      }
      return json({ received: true, statut: "ECHEC" });
    }

    // Montant d'origine (avant conversion carte) si fourni par YouCan.
    const baseAmount = Number(
      transaction.base_amount ?? transaction.baseAmount ?? NaN,
    );
    const baseDevise = String(
      transaction.base_currency ?? transaction.baseCurrency ?? "",
    ).toUpperCase();
    const montantCentimes = Number(transaction.amount);
    const devise = String(transaction.currency ?? "").toUpperCase();
    const attendu = Number(commande.montant_local ?? 0);
    const deviseAttendue = String(commande.devise_locale ?? "").toUpperCase();

    let montantOrigine: number | null = null;
    let deviseOrigine = "";
    if (Number.isFinite(baseAmount) && baseAmount > 0 && baseDevise) {
      // Certaines intégrations renvoient base_amount en unités majeures, d'autres
      // en centimes : on retient la valeur cohérente avec le montant attendu.
      montantOrigine = Math.abs(baseAmount - attendu) <= Math.abs(baseAmount / 100 - attendu)
        ? baseAmount
        : baseAmount / 100;
      deviseOrigine = baseDevise;
    } else if (Number.isFinite(montantCentimes) && devise) {
      montantOrigine = montantCentimes / 100;
      deviseOrigine = devise;
    }

    if (
      montantOrigine !== null && deviseOrigine && deviseOrigine === deviseAttendue &&
      attendu > 0
    ) {
      const entiere = DEVISES_ENTIERES.has(deviseAttendue);
      const tolerance = entiere ? 1 : 0.02;
      if (montantOrigine + tolerance < attendu) {
        console.error("youcanpay-webhook : montant incohérent", {
          order: orderId,
          attendu,
          recu: montantOrigine,
          devise: deviseOrigine,
        });
        return erreur("Montant YouCan Pay incohérent avec la commande.", 400);
      }
    } else if (devise && deviseAttendue && devise !== deviseAttendue) {
      // Paiement converti (ex. carte marocaine sur un prix USD) : on accepte,
      // mais on ne remplace pas le montant d'origine de la commande.
      console.warn("youcanpay-webhook : devise convertie acceptée", {
        order: orderId,
        devise,
        deviseAttendue,
      });
    }

    const transactionId = String(transaction.id ?? "");
    const montantStocke = montantOrigine !== null && deviseOrigine === deviseAttendue
      ? montantOrigine
      : null;
    const { error } = await admin
      .from("orders")
      .update({
        statut: "PAYE",
        paid_at: new Date().toISOString(),
        youcan_transaction_id: transactionId || null,
        ...(montantStocke !== null ? { montant_local: montantStocke } : {}),
        ...(deviseOrigine && deviseOrigine === deviseAttendue
          ? { devise_locale: deviseOrigine }
          : {}),
      })
      .eq("id", orderId)
      .in("statut", ["EN_ATTENTE", "ECHEC"]);
    if (error) throw new Error(`Mise à jour de la commande impossible : ${error.message}`);

    const bookOrder = await chargerBookOrderParOrder(orderId);
    if (bookOrder) {
      await admin
        .from("book_orders")
        .update({ statut: "PAYE" })
        .eq("id", bookOrder.id)
        .in("statut", ["EN_ATTENTE", "ECHEC"]);
      const runtime = (globalThis as {
        EdgeRuntime?: { waitUntil: (promesse: Promise<unknown>) => void };
      }).EdgeRuntime;
      runtime?.waitUntil(
        livrerBookOrder(orderId).catch((erreurLivraison) => {
          console.error("youcanpay-webhook : livraison livre", erreurLivraison);
        }),
      );
      return json({ received: true, statut: "PAYE", book_order_id: bookOrder.id });
    }

    try {
      await livrerCommande(orderId);
    } catch (erreurLivraison) {
      console.error("youcanpay-webhook : livraison après paiement", erreurLivraison);
      return erreur("Paiement reçu, mais livraison en échec. Réessayez.", 500);
    }

    return json({ received: true, statut: "PAYE", order_id: orderId });
  } catch (erreurInterne) {
    console.error("youcanpay-webhook :", erreurInterne);
    return erreur("Traitement du webhook YouCan Pay impossible.", 500);
  }
});

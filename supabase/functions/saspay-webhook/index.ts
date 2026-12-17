// ============================================================================
//  saspay-webhook — confirmation fiable du paiement (signature HMAC vérifiée).
//  Sécurité : X-Webhook-Signature + X-Webhook-Timestamp (fenêtre de 300 s).
//
//  Traite les kits (`orders`) ET les abonnements Studio Live
//  (`studio_subscriptions`) : SasPay renvoie l'objet ciblé dans `metadata`.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { signatureWebhookValide } from "../_shared/saspay.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerCommandeParSession, livrerCommande, type Commande } from "../_shared/fulfillment.ts";
import { chargerBookOrderParOrder, livrerBookOrder } from "../_shared/book-delivery.ts";
import { enArrierePlan } from "../_shared/background.ts";
import { OFFRES } from "../_shared/config.ts";
import { DEVISES_ENTIERES } from "../_shared/countries.ts";
import {
  activerAbonnementStudio,
  chargerAbonnement,
  chargerAbonnementParSession,
  type StudioAbonnement,
} from "../_shared/studio.ts";
import {
  activerSubscriptionAgence,
  chargerSubscriptionAgence,
  chargerSubscriptionAgenceParRef,
  verifierMontantSaspay,
  type SubscriptionAgence,
} from "../_shared/agence-subscriptions.ts";
import { chargerPaiementDevis, chargerPaiementDevisParSession, confirmerPaiementDevis } from "../_shared/devis.ts";

interface WebhookSaspay {
  event?: string;
  data?: Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  const corpsBrut = await req.text();
  const signature = req.headers.get("X-Webhook-Signature") ?? req.headers.get("x-webhook-signature");
  const timestamp = req.headers.get("X-Webhook-Timestamp") ?? req.headers.get("x-webhook-timestamp");

  if (!(await signatureWebhookValide(corpsBrut, signature, timestamp))) {
    return erreur("Signature de webhook invalide.", 401);
  }

  let payload: WebhookSaspay;
  try {
    payload = JSON.parse(corpsBrut) as WebhookSaspay;
  } catch {
    return erreur("Corps JSON invalide.", 400);
  }

  const evenement = payload.event ?? req.headers.get("X-Webhook-Event") ?? "";
  if (!evenement.startsWith("transaction.")) {
    return json({ received: true, ignored: evenement || "événement inconnu" });
  }

  try {
    const admin = adminClient();
    const data = payload.data ?? {};
    const metadata = (data.metadata ?? {}) as Record<string, unknown>;
    const sessionBrute = data.checkout_session_id ?? data.session_id ?? data.session;
    const sessionId = typeof sessionBrute === "string" ? sessionBrute : undefined;

    // ------------------------------------------------------------------
    // 1. STUDIO LIVE (abonnement)
    // ------------------------------------------------------------------
    const subscriptionIdBrut = metadata.subscription_id ?? data.subscription_id;
    const subscriptionId = typeof subscriptionIdBrut === "string" ? subscriptionIdBrut : undefined;
    let abonnement: StudioAbonnement | null = null;

    // `studio_subscriptions` est archivée (legacy_studio_subscriptions, migration
    // 03100) : on tolère son absence pour ne pas bloquer les abonnements Studio
    // Agence (`subscriptions`) ni les commandes kits.
    if (subscriptionId && UUID.test(subscriptionId)) {
      try {
        abonnement = await chargerAbonnement(subscriptionId);
      } catch (e) {
        console.warn(
          "saspay-webhook : Studio Live (studio_subscriptions) indisponible :",
          e instanceof Error ? e.message : e,
        );
      }
    }
    if (!abonnement && sessionId) {
      try {
        abonnement = await chargerAbonnementParSession(sessionId);
      } catch (e) {
        console.warn(
          "saspay-webhook : Studio Live (studio_subscriptions) indisponible :",
          e instanceof Error ? e.message : e,
        );
      }
    }

    if (abonnement) {
      if (evenement === "transaction.failed" || evenement === "transaction.cancelled") {
        if (abonnement.status === "EN_ATTENTE") {
          await admin
            .from("studio_subscriptions")
            .update({ status: "ECHEC" })
            .eq("id", abonnement.id);
        }
        return json({ received: true, statut: "ECHEC", subscription_id: abonnement.id });
      }

      if (evenement !== "transaction.success") {
        return json({ received: true, ignored: evenement, subscription_id: abonnement.id });
      }

      if (abonnement.status === "ACTIF" || abonnement.status === "EXPIRE") {
        return json({
          received: true,
          ignored: "abonnement déjà activé",
          subscription_id: abonnement.id,
        });
      }

      const paymentId = (data.payment_id ?? data.id ?? data.transaction_id) as string | undefined;
      if (paymentId) {
        await admin
          .from("studio_subscriptions")
          .update({ saspay_payment_id: paymentId })
          .eq("id", abonnement.id);
      }

      // Le client reçoit sa réponse 2xx tout de suite : l'activation et la
      // génération du guide (30-90 s) continuent en tâche de fond.
      enArrierePlan(activerAbonnementStudio(abonnement.id, { attendreGuide: false }));

      return json(
        { received: true, subscription_id: abonnement.id, statut: "ACTIF" },
        202,
      );
    }

    // ------------------------------------------------------------------
    // 1 bis. STUDIO AGENCE (table `subscriptions`) — reconnu par
    // `metadata.subscription_id` (ou par la session SasPay en `payment_ref`).
    // ------------------------------------------------------------------
    let abonnementAgence: SubscriptionAgence | null = null;
    if (subscriptionId && UUID.test(subscriptionId)) {
      abonnementAgence = await chargerSubscriptionAgence(admin, subscriptionId);
    }
    if (!abonnementAgence && sessionId) {
      abonnementAgence = await chargerSubscriptionAgenceParRef(admin, sessionId);
    }

    if (abonnementAgence) {
      if (abonnementAgence.provider && abonnementAgence.provider !== "saspay") {
        return erreur("Cet abonnement n'a pas été payé via SasPay.", 409);
      }
      const echecAgence = evenement === "transaction.failed" ||
        evenement === "transaction.cancelled" || evenement === "transaction.canceled";
      if (echecAgence) {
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
      if (evenement !== "transaction.success") {
        return json({
          received: true,
          ignored: evenement,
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

      const controle = verifierMontantSaspay(
        data,
        Number(abonnementAgence.montant ?? 0),
        String(abonnementAgence.devise ?? ""),
      );
      if (!controle.ok) {
        console.error("saspay-webhook : montant abonnement Studio Agence incohérent", {
          subscription: abonnementAgence.id,
          attendu: abonnementAgence.montant,
          deviseAttendue: abonnementAgence.devise,
          recu: controle.montant,
          deviseRecue: controle.devise,
          raison: controle.raison,
        });
        return erreur("Montant SasPay incohérent avec l'abonnement Studio Agence.", 400);
      }

      const paymentIdAgence = (data.payment_id ?? data.id ?? data.transaction_id) as
        | string
        | undefined;
      const activationAgence = await activerSubscriptionAgence(admin, abonnementAgence, {
        paymentRef: paymentIdAgence ?? abonnementAgence.payment_ref ?? null,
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
    // 1 ter. PAIEMENT DE DEVIS (étape 6) — metadata.quote_payment_id / session.
    //  Branch isolée : ne modifie ni les kits ni les abonnements.
    // ------------------------------------------------------------------
    {
      const idDevisBrut = metadata.quote_payment_id ?? data.quote_payment_id;
      let paiementDevis = null as Awaited<ReturnType<typeof chargerPaiementDevis>>;
      if (typeof idDevisBrut === "string" && UUID.test(idDevisBrut)) paiementDevis = await chargerPaiementDevis(admin, idDevisBrut);
      if (!paiementDevis && sessionId) paiementDevis = await chargerPaiementDevisParSession(admin, sessionId);
      if (!paiementDevis) {
        const orderBrut = metadata.order_id ?? data.order_id;
        if (typeof orderBrut === "string" && UUID.test(orderBrut)) paiementDevis = await chargerPaiementDevis(admin, orderBrut);
      }
      if (paiementDevis) {
        if (paiementDevis.passerelle && paiementDevis.passerelle !== "saspay") {
          return erreur("Ce paiement de devis n'a pas été initié via SasPay.", 409);
        }
        const echecDevis = evenement === "transaction.failed" || evenement === "transaction.cancelled" || evenement === "transaction.canceled";
        if (echecDevis) {
          await admin.from("quote_payments").update({ statut: "failed" }).eq("id", paiementDevis.id).eq("statut", "pending");
          return json({ received: true, statut: "ECHEC", devis: true, payment_id: paiementDevis.id });
        }
        if (evenement !== "transaction.success") return json({ received: true, ignored: evenement, devis: true });
        const controleDevis = verifierMontantSaspay(data, Number(paiementDevis.montant), String(paiementDevis.devise));
        if (!controleDevis.ok) {
          console.error("saspay-webhook : montant devis incohérent", { payment: paiementDevis.id, attendu: paiementDevis.montant, recu: controleDevis.montant, raison: controleDevis.raison });
          return erreur("Montant SasPay incohérent avec le devis.", 400);
        }
        const paymentIdDevis = (data.payment_id ?? data.id ?? data.transaction_id) as string | undefined;
        const confirmation = await confirmerPaiementDevis(admin, paiementDevis.id, { providerRef: paymentIdDevis ?? null });
        if (!confirmation.ok) {
          console.error("saspay-webhook : confirmation devis", confirmation.error);
          return erreur("Confirmation du paiement de devis impossible.", 500);
        }
        return json({ received: true, paid: true, devis: true, ...confirmation });
      }
    }

    // ------------------------------------------------------------------
    // 2. KITS (commandes)
    // ------------------------------------------------------------------
    let commande: Commande | null = null;

    const orderIdBrut = metadata.order_id ?? data.order_id;
    const orderId = typeof orderIdBrut === "string" && UUID.test(orderIdBrut) ? orderIdBrut : undefined;
    if (orderId) {
      const { data: ligne } = await admin.from("orders").select("*").eq("id", orderId).maybeSingle();
      commande = (ligne as Commande | null) ?? null;
    }

    if (!commande && sessionId) commande = await chargerCommandeParSession(sessionId);

    if (!commande) {
      console.warn("Webhook SasPay : commande ou abonnement introuvable.", { evenement, data });
      return json({ received: true, ignored: "commande introuvable" });
    }

    if (evenement !== "transaction.success") {
      // Échec ou annulation : ne jamais écraser un paiement déjà réussi.
      if (evenement === "transaction.failed" || evenement === "transaction.cancelled") {
        await admin
          .from("orders")
          .update({ statut: "ECHEC" })
          .eq("id", commande.id)
          .in("statut", ["EN_ATTENTE"]);
        const bookEchec = await chargerBookOrderParOrder(commande.id);
        if (bookEchec) {
          await admin
            .from("book_orders")
            .update({ statut: "ECHEC" })
            .eq("id", bookEchec.id)
            .in("statut", ["EN_ATTENTE"]);
        }
      }
      return json({ received: true, ignored: evenement });
    }

    // Contrôle du montant/devise quand le webhook les fournit (anti-sous-paiement).
    const montantRecu = Number(
      String(data.amount ?? data.montant ?? data.total ?? "").replace(",", "."),
    );
    if (Number.isFinite(montantRecu) && montantRecu > 0) {
      const attendu = Number(commande.montant_local ?? commande.montant_fcfa ?? 0);
      const deviseAttendue = String(commande.devise_locale ?? commande.devise ?? "").toUpperCase();
      const deviseRecue = String(data.currency ?? data.devise ?? "").toUpperCase();
      const entiere = DEVISES_ENTIERES.has(deviseAttendue);
      const tolerance = entiere ? 1 : 0.02;
      if (deviseRecue && attendu > 0 && deviseRecue !== deviseAttendue) {
        console.error("Webhook SasPay : devise incohérente", { deviseRecue, deviseAttendue });
        return erreur("Devise SasPay incohérente avec la commande.", 400);
      }
      if (attendu > 0 && montantRecu + tolerance < attendu) {
        console.error("Webhook SasPay : montant insuffisant", { montantRecu, attendu });
        return erreur("Montant SasPay insuffisant pour cette commande.", 400);
      }
    }

    const paymentId = (data.payment_id ?? data.id ?? data.transaction_id) as string | undefined;

    const { data: passagePaye } = await admin
      .from("orders")
      .update({
        statut: "PAYE",
        paid_at: new Date().toISOString(),
        saspay_payment_id: paymentId ?? commande.saspay_payment_id,
      })
      .eq("id", commande.id)
      .in("statut", ["EN_ATTENTE", "ECHEC"])
      .select("id")
      .maybeSingle();

    if (passagePaye) {
      await admin.from("transactions").insert({
        user_id: commande.user_id,
        provider: "saspay",
        transaction_token: paymentId ?? commande.saspay_session_id,
        product_id: OFFRES[commande.produit_type]?.productId ?? null,
        amount_paid: commande.montant_local ?? commande.montant_fcfa,
        currency: commande.devise_locale ?? commande.devise,
        status: "success",
      });
    }

    // Le client reçoit sa réponse 2xx tout de suite : la génération (30-90 s)
    // continue en tâche de fond.
    const bookOrder = await chargerBookOrderParOrder(commande.id);
    if (bookOrder) {
      await admin
        .from("book_orders")
        .update({ statut: "PAYE" })
        .eq("id", bookOrder.id)
        .in("statut", ["EN_ATTENTE", "ECHEC"]);
      enArrierePlan(livrerBookOrder(commande.id));
      return json({ received: true, order_id: commande.id, book_order_id: bookOrder.id, statut: "EN_COURS" }, 202);
    }

    enArrierePlan(livrerCommande(commande.id));

    return json({ received: true, order_id: commande.id, statut: "EN_COURS" }, 202);
  } catch (erreurInterne) {
    console.error("saspay-webhook :", erreurInterne);
    return erreur("Traitement du webhook impossible.", 500);
  }
});

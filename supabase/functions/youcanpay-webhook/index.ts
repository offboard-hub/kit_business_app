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
import { clePriveeYoucan, environnementYoucan } from "../_shared/youcan.ts";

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
    if (!commande) return erreur("Commande introuvable.", 404);
    if (commande.provider !== "youcan") {
      return erreur("Cette commande n'a pas été payée via YouCan Pay.", 409);
    }
    if (commande.statut === "LIVRE") {
      return json({ received: true, already_fulfilled: true });
    }

    if (echec) {
      await admin.from("orders").update({ statut: "ECHEC" }).eq("id", orderId);
      return json({ received: true, statut: "ECHEC" });
    }

    const montantCentimes = Number(transaction.amount);
    const devise = String(transaction.currency ?? "").toUpperCase();
    const montant = Number.isFinite(montantCentimes) ? montantCentimes / 100 : null;

    if (montant === null || Math.abs(montant - Number(commande.montant_local ?? 0)) > 0.01) {
      console.error("youcanpay-webhook : montant incohérent", {
        order: orderId,
        attendu: commande.montant_local,
        recu: montant,
        devise,
      });
      return erreur("Montant YouCan Pay incohérent avec la commande.", 400);
    }
    if (commande.devise_locale && devise && commande.devise_locale.toUpperCase() !== devise) {
      return erreur("Devise YouCan Pay incohérente avec la commande.", 400);
    }

    const transactionId = String(transaction.id ?? "");
    const { error } = await admin
      .from("orders")
      .update({
        statut: "PAYE",
        paid_at: new Date().toISOString(),
        youcan_transaction_id: transactionId || null,
        ...(montant !== null ? { montant_local: montant } : {}),
        ...(devise ? { devise_locale: devise } : {}),
      })
      .eq("id", orderId)
      .in("statut", ["EN_ATTENTE", "ECHEC"]);
    if (error) throw new Error(`Mise à jour de la commande impossible : ${error.message}`);

    const bookOrder = await chargerBookOrderParOrder(orderId);
    if (bookOrder) {
      await admin.from("book_orders").update({ statut: "PAYE" }).eq("id", bookOrder.id);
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

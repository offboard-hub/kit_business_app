// ============================================================================
//  book-status — état de préparation des 3 produits (polling client).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParOrder, chargerBookOrderParToken } from "../_shared/book-delivery.ts";
import { SITE_URL } from "../_shared/config.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return erreur("Méthode non autorisée.", 405);

  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const orderId = url.searchParams.get("order_id") ?? "";
  const bo = token
    ? await chargerBookOrderParToken(token)
    : await chargerBookOrderParOrder(orderId);
  if (!bo) return erreur("Commande introuvable.", 404);

  const { data: produits } = await adminClient()
    .from("book_products")
    .select("type, statut, error_message")
    .eq("book_order_id", bo.id);

  const { data: paiement } = await adminClient()
    .from("orders")
    .select("numero_commande")
    .eq("id", bo.order_id)
    .maybeSingle();

  const base = SITE_URL.replace(/\/$/, "");
  return json({
    success: true,
    book_order_id: bo.id,
    order_id: bo.order_id,
    numero_commande: paiement?.numero_commande ?? null,
    offre: bo.offre,
    statut: bo.statut,
    produits: (produits ?? []).map((p: Record<string, unknown>) => ({
      type: p.type,
      statut: p.statut,
      error: p.error_message ?? null,
      lien: `${base}/functions/v1/book-access?token=${encodeURIComponent(bo.access_token)}&type=${p.type}`,
    })),
    liens: {
      livre: `${base}/functions/v1/book-access?token=${encodeURIComponent(bo.access_token)}&type=livre`,
      prompts: `${base}/functions/v1/book-access?token=${encodeURIComponent(bo.access_token)}&type=prompts`,
      sheet: `${base}/functions/v1/book-access?token=${encodeURIComponent(bo.access_token)}&type=sheet`,
    },
  });
});

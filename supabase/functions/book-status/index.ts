// ============================================================================
//  book-status — état de préparation des produits (polling client).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParOrder, chargerBookOrderParToken } from "../_shared/book-delivery.ts";
import { lienProduitBook, lienPromptsBook, lienSiteBook } from "../_shared/config.ts";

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
    .select("numero_commande, statut, provider, paid_at")
    .eq("id", bo.order_id)
    .maybeSingle();

  return json({
    success: true,
    book_order_id: bo.id,
    order_id: bo.order_id,
    numero_commande: paiement?.numero_commande ?? null,
    offre: bo.offre,
    statut: bo.statut,
    paiement_statut: paiement?.statut ?? null,
    provider: paiement?.provider ?? null,
    paye: ["PAYE", "LIVRE"].includes(String(paiement?.statut ?? "")),
    failed: String(paiement?.statut ?? "") === "ECHEC",
    produits: (produits ?? []).map((p: Record<string, unknown>) => ({
      type: p.type,
      statut: p.statut,
      error: p.error_message ?? null,
      lien: String(p.type) === "prompts"
        ? lienPromptsBook(bo.access_token)
        : String(p.type) === "site"
        ? lienSiteBook(bo.access_token)
        : lienProduitBook(bo.access_token, String(p.type)),
    })),
    liens: {
      livre: lienProduitBook(bo.access_token, "livre"),
      prompts: lienPromptsBook(bo.access_token),
      sheet: lienProduitBook(bo.access_token, "sheet"),
      site: lienSiteBook(bo.access_token),
    },
  });
});

// ============================================================================
//  book-access — lien protégé par access_token, redirige vers une URL signée.
//  Aucun bucket public : chaque téléchargement expire.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParToken } from "../_shared/book-delivery.ts";

const TYPES = new Set(["livre", "prompts", "sheet", "site"]);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return erreur("Méthode non autorisée.", 405);

  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const type = (url.searchParams.get("type") ?? "").toLowerCase();
  if (!TYPES.has(type)) return erreur("Produit inconnu.", 400);

  const bo = await chargerBookOrderParToken(token);
  if (!bo) return erreur("Lien invalide ou expiré.", 404);

  const { data: produit } = await adminClient()
    .from("book_products")
    .select("statut, pdf_path, storage_path, sheet_url")
    .eq("book_order_id", bo.id)
    .eq("type", type)
    .maybeSingle();

  if (!produit) return erreur("Ce produit n'est pas inclus dans votre commande.", 404);
  if (produit.statut !== "PRET") {
    return erreur("Votre produit est encore en préparation. Réessayez dans quelques instants.", 409);
  }

  if (type === "sheet" && produit.sheet_url) {
    return Response.redirect(String(produit.sheet_url), 302);
  }

  const chemin = String(produit.pdf_path ?? produit.storage_path ?? "");
  if (!chemin) return erreur("Fichier introuvable.", 404);

  const { data: signe, error } = await adminClient()
    .storage
    .from("book-files")
    .createSignedUrl(chemin, 600);
  if (error || !signe?.signedUrl) {
    return erreur("Impossible de générer le lien de téléchargement.", 500);
  }

  return Response.redirect(signe.signedUrl, 302);
});

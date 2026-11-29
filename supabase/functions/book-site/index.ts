// ============================================================================
//  book-site — renvoie le HTML du site vitrine pour la page statique.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParToken } from "../_shared/book-delivery.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return erreur("Méthode non autorisée.", 405);

  const token = new URL(req.url).searchParams.get("token") ?? "";
  const bo = await chargerBookOrderParToken(token);
  if (!bo) return erreur("Lien invalide ou expiré.", 404);

  const admin = adminClient();
  const { data: produit } = await admin
    .from("book_products")
    .select("statut, storage_path")
    .eq("book_order_id", bo.id)
    .eq("type", "site")
    .maybeSingle();
  if (!produit || produit.statut !== "PRET" || !produit.storage_path) {
    return erreur("Le site vitrine est encore en préparation.", 409);
  }

  const { data: fichier, error } = await admin.storage
    .from("book-files")
    .download(String(produit.storage_path));
  if (error || !fichier) return erreur("Site vitrine introuvable.", 404);

  return json({
    success: true,
    prenom: bo.prenom,
    metier: bo.metier_label ?? bo.metier_code,
    html: await fichier.text(),
  });
});

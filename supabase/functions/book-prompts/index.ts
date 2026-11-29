// ============================================================================
//  book-prompts — données JSON des 15 prompts + 10 scripts.
//  La page publique statique /prompts.html affiche les boutons Copier.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParToken } from "../_shared/book-delivery.ts";
import { lienProduitBook, SITE_URL } from "../_shared/config.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return erreur("Méthode non autorisée.", 405);

  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const bo = await chargerBookOrderParToken(token);
  if (!bo) return erreur("Lien invalide ou expiré.", 404);

  const { data: produit } = await adminClient()
    .from("book_products")
    .select("statut, preview_json")
    .eq("book_order_id", bo.id)
    .eq("type", "prompts")
    .maybeSingle();
  if (!produit || produit.statut !== "PRET") {
    return erreur("Les prompts sont encore en préparation.", 409);
  }

  const data = (produit.preview_json ?? {}) as Record<string, unknown>;
  const prompts = (data.prompts_ia ?? data.prompts ?? []) as Array<Record<string, unknown>>;
  const scripts = (data.scripts_whatsapp ?? []) as Array<Record<string, unknown>>;
  const profil = (data.profil ?? null) as Record<string, unknown> | null;

  if (
    url.searchParams.get("format") === "json" ||
    (req.headers.get("accept") ?? "").includes("application/json")
  ) {
    return json({
      success: true,
      prenom: bo.prenom,
      metier: bo.metier_label ?? bo.metier_code,
      pays: bo.pays_label ?? bo.pays_code,
      pdf: lienProduitBook(token, "prompts"),
      prompt_count: prompts.length,
      script_count: scripts.length,
      profil,
      prompts_ia: prompts,
      scripts_whatsapp: scripts,
    });
  }

  return Response.redirect(
    `${SITE_URL}/prompts.html?token=${encodeURIComponent(token)}`,
    302,
  );
});

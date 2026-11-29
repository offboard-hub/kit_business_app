// ============================================================================
//  book-preview — aperçus gratuits (livre, prompts, sheet), mis en cache.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { paysParCode } from "../_shared/config.ts";
import { apercuDepuisModele } from "../_shared/book-types.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return erreur("Méthode non autorisée.", 405);

  const url = new URL(req.url);
  const metier = (url.searchParams.get("metier_code") ?? "").trim().toLowerCase();
  const pays = paysParCode(url.searchParams.get("pays_code"));
  if (!metier || !pays) return erreur("Métier ou pays invalide.", 400);

  const admin = adminClient();
  const { data: cache } = await admin
    .from("book_previews")
    .select("payload")
    .eq("metier_code", metier)
    .eq("pays_code", pays.code)
    .maybeSingle();

  if (cache?.payload) {
    return json({ success: true, cached: true, ...(cache.payload as Record<string, unknown>) });
  }

  const { data: sources } = await admin.from("sources_data")
    .select("chiffre, libelle, source, annee, metier_code")
    .eq("pays_code", pays.code);

  const retenues = (sources ?? []).filter((s: Record<string, unknown>) =>
    ["general", metier].includes(String(s.metier_code ?? "").toLowerCase())
  ).map((s: Record<string, unknown>) => ({
    chiffre: String(s.chiffre ?? ""),
    libelle: s.libelle ? String(s.libelle) : null,
    source: String(s.source ?? ""),
    annee: Number(s.annee ?? 0),
  })).filter((s) => s.chiffre && s.source && s.annee > 0);

  const charge = {
    metier_code: metier,
    pays_code: pays.code,
    pays_label: pays.nom,
    devise: pays.devise,
    ...apercuDepuisModele({
      metierLabel: metier,
      paysLabel: pays.nom,
      devise: pays.devise,
      sources: retenues,
    }),
  };

  await admin.from("book_previews").upsert({
    metier_code: metier,
    pays_code: pays.code,
    payload: charge,
  }, { onConflict: "metier_code,pays_code" });

  return json({ success: true, cached: false, ...charge });
});

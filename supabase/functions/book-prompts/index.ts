// ============================================================================
//  book-prompts — version web protégée des 20 prompts, avec bouton Copier.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParToken } from "../_shared/book-delivery.ts";
import { lienProduitBook } from "../_shared/config.ts";

function echapper(valeur: unknown): string {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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

  const prompts = ((produit.preview_json as Record<string, unknown> | null)?.prompts ?? []) as Array<Record<string, unknown>>;
  const pdf = lienProduitBook(token, "prompts");

  if (
    url.searchParams.get("format") === "json" ||
    (req.headers.get("accept") ?? "").includes("application/json")
  ) {
    return json({
      success: true,
      prenom: bo.prenom,
      metier: bo.metier_label ?? bo.metier_code,
      pays: bo.pays_label ?? bo.pays_code,
      pdf,
      prompts,
    });
  }

  const cartes = prompts.map((p) => `
    <article class="carte">
      <div class="meta">${echapper(p.categorie)}</div>
      <h2>${echapper(p.titre)}</h2>
      <p class="objectif">${echapper(p.objectif)}</p>
      <pre id="prompt-${echapper(p.titre).replace(/[^a-zA-Z0-9]/g, "-")}">${echapper(p.prompt)}</pre>
      <button type="button" onclick="copier(this)">Copier le prompt</button>
      ${Array.isArray(p.variables_a_remplacer) && p.variables_a_remplacer.length
        ? `<p class="variables">Variables : ${p.variables_a_remplacer.map((v) => echapper(v)).join(", ")}</p>`
        : ""}
    </article>`).join("");

  return new Response(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Mes 20 prompts — e-booklive</title>
<style>
  :root{color-scheme:dark}*{box-sizing:border-box}
  body{margin:0;background:#07101F;color:#F3E9D2;font-family:Arial,Helvetica,sans-serif;padding:22px}
  .entete{max-width:760px;margin:0 auto 20px}h1{font-size:24px;margin:0 0 8px}
  .entete p{color:#A7B0C0;font-size:13px;line-height:1.5}
  .pdf{display:inline-block;margin:6px 0 16px;background:#E7B84B;color:#07101F;text-decoration:none;font-weight:800;padding:10px 14px;border-radius:10px;font-size:12px}
  .carte{max-width:760px;margin:0 auto 14px;background:#111827;border:1px solid rgba(231,184,75,.25);border-radius:14px;padding:16px}
  .meta{color:#34D399;font-size:10px;letter-spacing:.08em;text-transform:uppercase}
  h2{font-size:16px;margin:4px 0 6px}.objectif{color:#A7B0C0;font-size:12px;margin:0 0 8px}
  pre{white-space:pre-wrap;background:#07101F;border:1px solid #263244;border-radius:9px;padding:10px;font-family:inherit;font-size:12px;line-height:1.5;color:#F3E9D2}
  button{margin-top:8px;border:0;border-radius:8px;background:#E7B84B;color:#07101F;font-weight:800;padding:8px 12px;font-size:11px;cursor:pointer}
  .variables{color:#7F8BA3;font-size:10px;margin:8px 0 0}
  @media(max-width:600px){body{padding:12px}.carte{padding:12px}}
</style></head><body>
<div class="entete">
  <h1>Vos 20 prompts</h1>
  <p>Pour ${echapper(bo.metier_label || bo.metier_code)} en ${echapper(bo.pays_label || bo.pays_code)}. Remplacez les variables entre accolades par vos informations réelles.</p>
  <a class="pdf" href="${pdf}">Télécharger la version PDF</a>
</div>
${cartes}
<script>
  async function copier(bouton) {
    const bloc = bouton.parentElement.querySelector('pre');
    try { await navigator.clipboard.writeText(bloc.innerText); bouton.textContent = 'Copié !'; }
    catch (_) { bouton.textContent = 'Sélectionnez le texte'; }
    setTimeout(() => { bouton.textContent = 'Copier le prompt'; }, 1800);
  }
</script>
</body></html>`, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
});

// ============================================================================
//  book-resend — renvoie l'email de livraison avec les liens corrigés.
//  Protégé par l'access_token de la commande.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chargerBookOrderParToken } from "../_shared/book-delivery.ts";
import { emailBookHtml, envoyerEmail } from "../_shared/delivery.ts";

const LIBELLES: Record<string, string> = {
  livre: "Livre stratégique (PDF)",
  prompts: "15 prompts + 10 scripts WhatsApp (PDF + web)",
  sheet: "Sheet de gestion (Google Sheet / Excel)",
  site: "Site vitrine",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  const corps = await req.json().catch(() => ({})) as Record<string, unknown>;
  const token = String(corps.token ?? "");
  const bo = await chargerBookOrderParToken(token);
  if (!bo) return erreur("Lien invalide ou expiré.", 404);

  const { data: produits } = await adminClient()
    .from("book_products")
    .select("type")
    .eq("book_order_id", bo.id)
    .eq("statut", "PRET");
  const prets = (produits ?? []).map((p: Record<string, unknown>) => String(p.type));
  if (!prets.length) return erreur("Aucun produit prêt à envoyer.", 409);

  const { data: paiement } = await adminClient()
    .from("orders")
    .select("numero_commande, provider, montant_local, devise_locale, montant_fcfa")
    .eq("id", bo.order_id)
    .maybeSingle();

  const html = emailBookHtml({
    prenom: bo.prenom,
    numeroCommande: paiement?.numero_commande ?? null,
    nomProjet: bo.nom_projet,
    metierLabel: bo.metier_label ?? bo.metier_code,
    paysLabel: bo.pays_label ?? bo.pays_code,
    offre: bo.offre === "pack" ? `Pack Complet (${prets.length} produits)` : (LIBELLES[bo.offre] ?? bo.offre),
    accessToken: bo.access_token,
    produits: prets.map((type) => ({ type: type as "livre" | "prompts" | "sheet" | "site", libelle: LIBELLES[type] ?? type })),
    paiement: paiement
      ? {
        provider: paiement.provider,
        montant: paiement.montant_local,
        devise: paiement.devise_locale,
        montantFcfa: paiement.montant_fcfa,
      }
      : undefined,
  });

  const envoi = await envoyerEmail({
    to: bo.email,
    subject: `Vos produits sont prêts — ${bo.nom_projet}`,
    html,
  });
  if (!envoi.ok) return erreur(envoi.error ?? "Envoi email impossible.", 502);
  return json({ success: true, email: bo.email, email_id: envoi.id ?? null });
});

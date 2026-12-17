// quote-public — page publique de devis/paiement (accès par token non devinable).
// Ne renvoie jamais les données internes (notes, e-mail/téléphone du lead, etc.).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { BASE_URL, preparerPaiementDevis, urlSigneeFacture } from "../_shared/devis.ts";
import { environnementYoucan } from "../_shared/youcan.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const admin = adminClient();
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const p: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(p.action ?? "info").toLowerCase();

    if (action === "config") {
      const { data } = await admin.from("admin_settings").select("cle,valeur").in("cle", ["lien_agenda"]);
      const lien = (data || []).find((r: any) => r.cle === "lien_agenda")?.valeur;
      const pub = (Deno.env.get("YOUCAN_PUBLISHABLE_KEY") ?? "").trim();
      return json({ success: true, lien_agenda: typeof lien === "string" ? lien : "", youcan_public_key: pub, youcan_mode: environnementYoucan(), whatsapp: "https://wa.me/212691601509", base_url: BASE_URL });
    }

    const token = String(p.token ?? "").trim();
    if (!UUID.test(token)) return erreur("Lien de devis invalide.", 400);
    const { data: quote } = await admin.from("quotes").select("*, lead:leads(nom,entreprise), payments:quote_payments(id,type,montant,devise,passerelle,statut,provider_ref,paid_at,created_at), invoices:invoices(id,numero,type,montant,devise,pdf_path,emis_at,payment_id)").eq("token", token).maybeSingle();
    if (!quote) return erreur("Devis introuvable.", 404);

    if (action === "info") {
      const paiements = ((quote as any).payments || []).map((x: any) => ({
        id: x.id, type: x.type, montant: Number(x.montant), devise: x.devise, passerelle: x.passerelle, statut: x.statut, paid_at: x.paid_at,
      }));
      const factures = ((quote as any).invoices || []).map((x: any) => ({ id: x.id, numero: x.numero, type: x.type, montant: Number(x.montant), devise: x.devise, emis_at: x.emis_at, payment_id: x.payment_id, telechargeable: !!x.pdf_path }));
      const expire = quote.statut === "expire" || (quote.statut === "envoye" && quote.validite && new Date(quote.validite).getTime() < Date.now());
      return json({ success: true, devis: {
        token, numero: quote.numero, description: quote.description, montant: Number(quote.montant), devise: quote.devise,
        acompte_pourcentage: Number(quote.acompte_pourcentage), conditions: quote.conditions, statut: expire ? "expire" : quote.statut,
        validite: quote.validite, envoye_at: quote.envoye_at, paye_at: quote.paye_at,
        lead: { nom: (quote as any).lead?.nom || "", entreprise: (quote as any).lead?.entreprise || "" },
        payments: paiements, invoices: factures,
      } });
    }

    if (action === "payer") {
      const paymentId = String(p.payment_id ?? "").trim();
      if (!UUID.test(paymentId)) return erreur("Paiement introuvable.", 400);
      if (quote.statut !== "envoye") return erreur(quote.statut === "paye" ? "Ce devis est déjà payé." : "Ce devis n'est pas payable.", 409);
      if (quote.validite && new Date(quote.validite).getTime() < Date.now()) {
        await admin.from("quotes").update({ statut: "expire" }).eq("id", quote.id);
        return erreur("Ce devis est expiré. Demandez un nouveau lien.", 409);
      }
      const { data: paiement } = await admin.from("quote_payments").select("*").eq("id", paymentId).eq("quote_id", quote.id).maybeSingle();
      if (!paiement) return erreur("Paiement introuvable.", 404);
      if (paiement.statut === "paid") return json({ success: true, already_paid: true, message: "Ce paiement est déjà réglé." });
      if (paiement.statut !== "pending") return erreur("Ce paiement n'est plus en attente.", 409);
      if (paiement.type === "solde") {
        const { data: acompte } = await admin.from("quote_payments").select("statut").eq("quote_id", quote.id).eq("type", "acompte").maybeSingle();
        if (acompte && acompte.statut !== "paid") return erreur("L'acompte doit être réglé avant le solde.", 409);
      }
      const { data: lead } = await admin.from("leads").select("*").eq("id", quote.lead_id).maybeSingle();
      if (!lead) return erreur("Client introuvable.", 404);
      const prep = await preparerPaiementDevis(admin, quote, lead, paiement);
      if (!prep.ok) return erreur(prep.error || "Préparation du paiement impossible.", 502);
      const pub = (Deno.env.get("YOUCAN_PUBLISHABLE_KEY") ?? "").trim();
      return json({ success: true, provider: prep.provider, token: prep.token, url: prep.url, public_key: prep.provider === "youcan" ? pub : undefined });
    }

    if (action === "receipt") {
      const invId = String(p.invoice_id ?? "").trim();
      if (!UUID.test(invId)) return erreur("Reçu introuvable.", 400);
      const { data: inv } = await admin.from("invoices").select("id,quote_id,pdf_path,numero").eq("id", invId).eq("quote_id", quote.id).maybeSingle();
      if (!inv || !inv.pdf_path) return erreur("Reçu introuvable.", 404);
      const u = await urlSigneeFacture(admin, inv.pdf_path, 3600);
      if (!u) return erreur("Lien du reçu indisponible.", 500);
      return json({ success: true, url: u, numero: inv.numero });
    }

    return erreur("Action inconnue.", 400);
  } catch (e) {
    console.error("quote-public:", e);
    return erreur("Erreur interne.", 500);
  }
});

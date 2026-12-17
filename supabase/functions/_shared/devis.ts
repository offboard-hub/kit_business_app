// ============================================================================
//  Étape 6 — devis, paiements uniques/acompte+solde, reçus PDF, e-mails, relances.
//  N'impacte pas les abonnements/paiements existants : utilisé par les
//  nouvelles branches « devis » des webhooks et par les Edge devis-*.
// ============================================================================
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { tokeniserYoucan } from "./youcan.ts";
import { creerSessionCheckout } from "./saspay.ts";

export const BASE_URL = (Deno.env.get("SITE_URL") ?? "https://e-booklive.offboard-hub.com").replace(/\/+$/, "");
export const DEVISES = ["MAD", "EUR", "USD", "FCFA", "XOF"] as const;
export const PASSERELLES: Record<string, "youcan" | "saspay"> = { MAD: "youcan", EUR: "youcan", USD: "youcan", FCFA: "saspay", XOF: "saspay" };

export type TypePaiement = "unique" | "acompte" | "solde";
export interface PaiementDevis {
  id: string; quote_id: string; type: TypePaiement; montant: number; devise: string; passerelle: string;
  statut: string; provider_ref: string | null; checkout_url: string | null; checkout_token: string | null;
  checkout_session: string | null; paid_at: string | null; created_at: string;
}

export function arrondi2(n: number): number { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
export function fmtMontant(n: number, devise: string): string {
  return Number(n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + devise;
}

/** Découpe un devis : 0 % ou 100 % = paiement unique ; 1–99 % = acompte + solde. */
export function echeancesDevis(montant: number, acomptePourcentage: number): Array<{ type: TypePaiement; montant: number }> {
  const total = arrondi2(montant);
  const pct = Math.max(0, Math.min(100, Math.round(Number(acomptePourcentage) || 0)));
  if (pct <= 0 || pct >= 100) return [{ type: "unique", montant: total }];
  const acompte = arrondi2(total * pct / 100);
  const solde = arrondi2(total - acompte);
  if (acompte <= 0 || solde <= 0) return [{ type: "unique", montant: total }];
  return [{ type: "acompte", montant: acompte }, { type: "solde", montant: solde }];
}

export async function prochainNumeroDevis(admin: any): Promise<string> {
  try {
    const { data, error } = await admin.rpc("prochain_numero_devis");
    if (!error && data) return String(data);
  } catch (_) {}
  return "DEV-" + new Date().getFullYear() + "-" + String(Date.now()).slice(-6);
}
export async function prochainNumeroFacture(admin: any): Promise<string> {
  try {
    const { data, error } = await admin.rpc("prochain_numero_facture");
    if (!error && data) return String(data);
  } catch (_) {}
  return "REC-" + new Date().getFullYear() + "-" + String(Date.now()).slice(-6);
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}
function dateMarocLongue(d = new Date()): string {
  try { return d.toLocaleDateString("fr-FR", { timeZone: "Africa/Casablanca", day: "2-digit", month: "long", year: "numeric" }); } catch (_) { return d.toISOString().slice(0, 10); }
}

export async function chargerPaiementDevis(admin: any, id: string): Promise<PaiementDevis | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await admin.from("quote_payments").select("*").eq("id", id).maybeSingle();
  return (data as PaiementDevis | null) ?? null;
}
export async function chargerPaiementDevisParSession(admin: any, session: string): Promise<PaiementDevis | null> {
  if (!session) return null;
  const { data } = await admin.from("quote_payments").select("*").eq("checkout_session", session).maybeSingle();
  return (data as PaiementDevis | null) ?? null;
}

export async function urlSigneeFacture(admin: any, path: string, expires = 604800): Promise<string | null> {
  try {
    const { data, error } = await admin.storage.from("factures").createSignedUrl(path, expires);
    if (error || !data?.signedUrl) return null;
    return String(data.signedUrl);
  } catch (_) { return null; }
}

export async function envoyerEmailResend(to: string, sujet: string, html: string, texte?: string): Promise<{ ok: boolean; error?: string }> {
  const cle = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM_EMAIL") ?? "Studio Agence <bonjour@e-booklive.offboard-hub.com>").trim();
  if (!cle) return { ok: false, error: "RESEND_API_KEY absente" };
  if (!to) return { ok: false, error: "destinataire manquant" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + cle },
      body: JSON.stringify({ from, to: [to], subject: sujet, html, text: texte ?? undefined }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!r.ok) return { ok: false, error: `Resend ${r.status}: ${(await r.text()).slice(0, 200)}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e instanceof Error ? e.message : e) }; }
}

// ---------------------------------------------------------------------------
//  PDF — reçu de paiement (simple, propre, sans mentions fiscales inventées)
// ---------------------------------------------------------------------------
export async function genererPdfRecu(params: {
  factureNumero: string; quoteNumero: string; type: TypePaiement; montant: number; devise: string;
  lead: { nom?: string | null; entreprise?: string | null; email?: string | null };
  description: string; paymentRef?: string | null; date?: Date;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const em = rgb(0.043, 0.231, 0.18); const ink = rgb(0.055, 0.102, 0.169); const muted = rgb(0.36, 0.42, 0.48); const gold = rgb(0.83, 0.65, 0.23); const cream = rgb(0.984, 0.973, 0.941);
  const safe = (s: any) => String(s ?? "").replace(/[\u202F\u00A0\u2009]/g, " ").replace(/[^\x20-\x7E\xA0-\xFF]/g, " ").slice(0, 120);
  // bandeau
  page.drawRectangle({ x: 0, y: height - 118, width, height: 118, color: em });
  page.drawText("e-booklive", { x: 44, y: height - 62, size: 23, font: bold, color: rgb(1, 1, 1) });
  page.drawText("STUDIO AGENCE", { x: 44, y: height - 82, size: 9, font: bold, color: gold });
  page.drawText("Reçu de paiement", { x: width - 190, y: height - 60, size: 15, font: bold, color: rgb(1, 1, 1) });
  page.drawText(safe(params.factureNumero), { x: width - 190, y: height - 80, size: 10, font: regular, color: rgb(0.9, 0.95, 0.92) });
  // titre / date
  let y = height - 156;
  page.drawText("REÇU DE PAIEMENT", { x: 44, y, size: 20, font: bold, color: em });
  y -= 18;
  page.drawText("Émis le " + dateMarocLongue(params.date), { x: 44, y, size: 9, font: regular, color: muted });
  page.drawText("Devis " + safe(params.quoteNumero), { x: width - 190, y, size: 9, font: regular, color: muted });
  // client
  y -= 30;
  page.drawText("CLIENT", { x: 44, y, size: 8, font: bold, color: muted });
  page.drawText("DÉTAIL DU PAIEMENT", { x: 300, y, size: 8, font: bold, color: muted });
  y -= 16;
  page.drawText(safe(params.lead.entreprise || params.lead.nom || "Client"), { x: 44, y, size: 12, font: bold, color: ink });
  page.drawText("Type : " + (params.type === "acompte" ? "Acompte" : params.type === "solde" ? "Solde" : "Paiement unique"), { x: 300, y, size: 10, font: regular, color: ink });
  y -= 15;
  if (params.lead.nom && params.lead.entreprise) { page.drawText(safe(params.lead.nom), { x: 44, y, size: 9.5, font: regular, color: ink }); }
  page.drawText("Devise : " + safe(params.devise), { x: 300, y, size: 9.5, font: regular, color: ink });
  y -= 14;
  page.drawText(safe(params.lead.email || ""), { x: 44, y, size: 9, font: regular, color: muted });
  page.drawText("Prestation : " + safe(params.description).slice(0, 48), { x: 300, y, size: 9, font: regular, color: ink });
  // montant
  y -= 44;
  page.drawRectangle({ x: 44, y: y - 34, width: width - 88, height: 62, color: cream });
  page.drawText("MONTANT REÇU", { x: 60, y: y + 6, size: 8, font: bold, color: muted });
  page.drawText(safe(fmtMontant(params.montant, params.devise)), { x: 60, y: y - 18, size: 22, font: bold, color: em });
  if (params.paymentRef) page.drawText("Réf. transaction : " + safe(params.paymentRef), { x: width - 250, y: y - 18, size: 7.5, font: regular, color: muted });
  y -= 68;
  page.drawText("Paiement confirmé par notre passerelle sécurisée (YouCan Pay / SasPay).", { x: 44, y, size: 9, font: regular, color: ink });
  y -= 14;
  page.drawText("Ce reçu atteste du paiement reçu par e-booklive — Studio Agence. Il ne constitue pas une facture fiscale.", { x: 44, y, size: 8, font: regular, color: muted });
  y -= 26;
  page.drawText("Prestation : " + safe(params.description), { x: 44, y, size: 9, font: regular, color: ink });
  // pied
  page.drawLine({ start: { x: 44, y: 82 }, end: { x: width - 44, y: 82 }, thickness: 0.6, color: rgb(0.9, 0.87, 0.8) });
  page.drawText("e-booklive — Studio Agence · bonjour@e-booklive.offboard-hub.com · WhatsApp +212 691 601 509", { x: 44, y: 66, size: 7.5, font: regular, color: muted });
  page.drawText("Merci de votre confiance.", { x: 44, y: 52, size: 8, font: bold, color: em });
  return await pdf.save();
}

// ---------------------------------------------------------------------------
//  Confirmation d'un paiement de devis (idempotente) — appelée par webhooks
//  ET par l'action admin de confirmation manuelle (virement/espèces).
// ---------------------------------------------------------------------------
export async function confirmerPaiementDevis(
  admin: any,
  paymentId: string,
  options: { providerRef?: string | null; manuel?: boolean } = {},
): Promise<{ ok: boolean; already?: boolean; error?: string; quote_id?: string; payment_id?: string; type?: string; full?: boolean; invoice_id?: string }> {
  try {
    const paiement = await chargerPaiementDevis(admin, paymentId);
    if (!paiement) return { ok: false, error: "Paiement de devis introuvable." };
    const dejaPaye = paiement.statut === "paid";
    if (!dejaPaye) {
      const patch: Record<string, any> = { statut: "paid", paid_at: new Date().toISOString() };
      if (options.providerRef) patch.provider_ref = options.providerRef;
      else if (paiement.provider_ref) patch.provider_ref = paiement.provider_ref;
      const { data: maj } = await admin.from("quote_payments").update(patch).eq("id", paiement.id).neq("statut", "paid").select("id").maybeSingle();
      if (!maj) {
        // Course entre deux webhooks : l'autre a déjà marqué payé.
        const { data: relu } = await admin.from("quote_payments").select("statut").eq("id", paiement.id).maybeSingle();
        if (relu?.statut === "paid") return await finaliserPaiementDevis(admin, paiement.id, true);
      }
    }
    return await finaliserPaiementDevis(admin, paiement.id, dejaPaye);
  } catch (e) {
    console.error("confirmerPaiementDevis:", e);
    return { ok: false, error: String(e instanceof Error ? e.message : e) };
  }
}

async function finaliserPaiementDevis(admin: any, paymentId: string, dejaPaye: boolean) {
  const paiement = await chargerPaiementDevis(admin, paymentId);
  if (!paiement) return { ok: false, error: "Paiement introuvable." };
  const { data: quote } = await admin.from("quotes").select("*").eq("id", paiement.quote_id).maybeSingle();
  if (!quote) return { ok: false, error: "Devis introuvable." };
  const { data: lead } = await admin.from("leads").select("*").eq("id", quote.lead_id).maybeSingle();
  if (!lead) return { ok: false, error: "Lead introuvable." };
  const full = paiement.type === "unique" || paiement.type === "solde";

  // 1) Reçu PDF (idempotent par payment_id).
  let facture: any = null;
  const { data: existante } = await admin.from("invoices").select("*").eq("payment_id", paiement.id).maybeSingle();
  if (existante) facture = existante;
  else {
    const numero = await prochainNumeroFacture(admin);
    const date = new Date();
    let pdfPath: string | null = null;
    let pdfErreur: string | null = null;
    try {
      const bytes = await genererPdfRecu({ factureNumero: numero, quoteNumero: quote.numero, type: paiement.type, montant: Number(paiement.montant), devise: paiement.devise, lead, description: quote.description || "Prestation Studio Agence", paymentRef: paiement.provider_ref || (optionsRef(paiement)), date });
      const chemin = `recus/${quote.numero}/${numero}.pdf`;
      const { error: upErr } = await admin.storage.from("factures").upload(chemin, bytes, { contentType: "application/pdf", upsert: true });
      if (!upErr) pdfPath = chemin; else { pdfErreur = "upload: " + upErr.message; console.error("upload reçu:", upErr.message); }
    } catch (e) { pdfErreur = "pdf: " + String(e instanceof Error ? e.message : e); console.error("PDF reçu:", e); }
    const { data: cree, error: invErr } = await admin.from("invoices").insert({
      quote_id: quote.id, lead_id: lead.id, client_id: null, numero, montant: Number(paiement.montant), devise: paiement.devise,
      pdf_path: pdfPath, type: paiement.type, payment_id: paiement.id, client_nom: lead.nom || lead.entreprise || null, client_email: lead.email || null,
      details: { quote_numero: quote.numero, payment_type: paiement.type, provider_ref: paiement.provider_ref || null, ...(pdfErreur ? { pdf_error: pdfErreur } : {}) },
    }).select("*").single();
    if (invErr) {
      const { data: relue } = await admin.from("invoices").select("*").eq("payment_id", paiement.id).maybeSingle();
      if (!relue) { console.error("insert invoice:", invErr.message); return { ok: false, error: "Reçu non créé : " + invErr.message }; }
      facture = relue;
    } else facture = cree;
  }

  // 2) Devis : acompte → créer le solde ; tout payé → paye + lead paye.
  if (paiement.type === "acompte") {
    await admin.from("quotes").update({ paye_acompte_at: quote.paye_acompte_at || new Date().toISOString() }).eq("id", quote.id);
    const echeances = echeancesDevis(Number(quote.montant), Number(quote.acompte_pourcentage));
    const solde = echeances.find((e) => e.type === "solde");
    if (solde) {
      await admin.from("quote_payments").upsert({ quote_id: quote.id, type: "solde", montant: solde.montant, devise: quote.devise, passerelle: quote.passerelle, statut: "pending" }, { onConflict: "quote_id,type", ignoreDuplicates: true });
    }
  }
  const { data: paiements } = await admin.from("quote_payments").select("id,type,statut").eq("quote_id", quote.id);
  const tousPayes = (paiements || []).length > 0 && (paiements || []).every((p: any) => p.statut === "paid");
  if (tousPayes) {
    await admin.from("quotes").update({ statut: "paye", paye_at: quote.paye_at || new Date().toISOString() }).eq("id", quote.id);
    await admin.from("leads").update({ statut: "paye" }).eq("id", lead.id);
  } else if (!dejaPaye) {
    await admin.from("leads").update({ statut: "devis_envoye" }).eq("id", lead.id).in("statut", ["nouveau", "contacte", "rdv_planifie"]);
  }

  // 3) Alerte admin + audit.
  const payload = { quote_id: quote.id, quote_numero: quote.numero, payment_id: paiement.id, type: paiement.type, montant: Number(paiement.montant), devise: paiement.devise, entreprise: lead.entreprise || "", nom: lead.nom || "", email: lead.email || "", full: tousPayes };
  await admin.from("telegram_outbox").upsert({ kind: "quote_paid", payload, dedupe_key: "quote_paid:" + paiement.id }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (!dejaPaye) {
    await admin.from("audit_log").insert({ client_id: null, user_id: null, action: "paiement_devis_confirme", cible: paiement.id, details: { quote_id: quote.id, type: paiement.type, montant: paiement.montant, devise: paiement.devise, manuel: false } });
  }

  // 4) Reçu par e-mail (une seule fois : details.receipt_sent sur la facture).
  let receiptSent = !!(facture?.details && facture.details.receipt_sent);
  if (!receiptSent && lead.email && facture) {
    const url = facture.pdf_path ? await urlSigneeFacture(admin, facture.pdf_path, 604800) : null;
    const montantTxt = fmtMontant(Number(paiement.montant), paiement.devise);
    const sujet = `Reçu de paiement ${facture.numero} — Studio Agence`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><strong>e-book<span style="color:#6ee7b7">live</span> · Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e;margin:0 0 8px">Paiement bien reçu ✅</h2><p>Bonjour ${esc(lead.nom || "")},</p><p>Nous confirmons la réception de votre paiement de <strong>${esc(montantTxt)}</strong> pour le devis <strong>${esc(quote.numero)}</strong> (${esc(paiement.type === "acompte" ? "acompte" : paiement.type === "solde" ? "solde" : "paiement unique")}).</p><p>Votre reçu PDF : <a href="${esc(url || BASE_URL + "/devis-paiement.html?token=" + quote.token)}">télécharger le reçu ${esc(facture.numero)}</a>${url ? "" : " (lien vers votre espace de paiement)"}.</p><p>${tousPayes ? "Votre devis est intégralement réglé : nous planifions la suite." : "L'acompte est enregistré ; le solde restant est payable depuis votre lien de devis."}</p><p style="font-size:11px;color:#7c8794">Référence : ${esc(paiement.provider_ref || paiement.id)} · ${esc(quote.numero)}</p><p>— Studio Agence</p></div></div>`;
    const envoi = await envoyerEmailResend(lead.email, sujet, html, `Paiement reçu : ${montantTxt} — reçu ${facture.numero} — devis ${quote.numero}.`);
    if (envoi.ok) {
      receiptSent = true;
      await admin.from("invoices").update({ details: { ...(facture.details || {}), receipt_sent: true } }).eq("id", facture.id);
    } else console.warn("reçu e-mail:", envoi.error);
  }

  // 5) Notification immédiate (le timer sert de secours).
  const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
  if (cronKey) {
    try { await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(10_000) }); } catch (_) {}
  }
  return { ok: true, already: dejaPaye, quote_id: quote.id, payment_id: paiement.id, type: paiement.type, full: tousPayes, invoice_id: facture?.id };
}

function optionsRef(p: PaiementDevis): string | null { return p.provider_ref || null; }

// ---------------------------------------------------------------------------
//  Préparation / rafraîchissement d'un lien de paiement (YouCan ou SasPay)
// ---------------------------------------------------------------------------
export async function preparerPaiementDevis(admin: any, quote: any, lead: any, paiement: PaiementDevis): Promise<{ ok: boolean; provider?: string; token?: string; url?: string; error?: string }> {
  try {
    if (paiement.statut !== "pending") return { ok: false, error: "Ce paiement n'est plus en attente." };
    const retourOk = `${BASE_URL}/devis-paiement.html?token=${encodeURIComponent(quote.token)}&retour=ok`;
    const retourKo = `${BASE_URL}/devis-paiement.html?token=${encodeURIComponent(quote.token)}&retour=ko`;
    if (paiement.passerelle === "youcan") {
      if (paiement.checkout_token) return { ok: true, provider: "youcan", token: paiement.checkout_token };
      const t = await tokeniserYoucan({ montant: Number(paiement.montant), devise: paiement.devise, orderId: paiement.id, successUrl: retourOk, errorUrl: retourKo });
      await admin.from("quote_payments").update({ checkout_token: t.tokenId, checkout_url: `/devis-paiement.html?token=${quote.token}&payer=${paiement.id}`, updated_at: new Date().toISOString() }).eq("id", paiement.id);
      return { ok: true, provider: "youcan", token: t.tokenId };
    }
    if (paiement.passerelle === "saspay") {
      if (paiement.checkout_url && !paiement.checkout_url.startsWith("/")) return { ok: true, provider: "saspay", url: paiement.checkout_url };
      const pays = ["SN", "CI", "CM", "BJ", "TG", "ML", "BF", "NE", "GN"].includes(String(quote.zone || "").toUpperCase()) ? String(quote.zone).toUpperCase() : "SN";
      const session = await creerSessionCheckout({
        montant: Number(paiement.montant), devise: paiement.devise === "FCFA" ? "XOF" : paiement.devise,
        description: `Devis ${quote.numero} — ${String(quote.description || "Studio Agence").slice(0, 90)}`,
        email: lead.email || "client@example.com", nom: lead.nom || lead.entreprise || "Client", telephone: lead.telephone || "+221000000000", pays,
        returnUrl: retourOk,
        metadata: { quote_payment_id: paiement.id, quote_id: quote.id, quote_numero: quote.numero, type: paiement.type },
      });
      await admin.from("quote_payments").update({ checkout_session: session.id, checkout_url: session.checkoutUrl, updated_at: new Date().toISOString() }).eq("id", paiement.id);
      return { ok: true, provider: "saspay", url: session.checkoutUrl };
    }
    return { ok: false, error: "Passerelle inconnue." };
  } catch (e) {
    console.error("preparerPaiementDevis:", e);
    return { ok: false, error: String(e instanceof Error ? e.message : e) };
  }
}

/** E-mail de devis (lien de paiement public). */
export async function envoyerEmailDevis(lead: any, quote: any, paiements: PaiementDevis[]): Promise<{ ok: boolean; error?: string }> {
  if (!lead?.email) return { ok: false, error: "E-mail du lead manquant." };
  const url = `${BASE_URL}/devis-paiement.html?token=${quote.token}`;
  const ech = paiements.map((p) => `<li>${p.type === "acompte" ? "Acompte" : p.type === "solde" ? "Solde" : "Paiement unique"} : <strong>${esc(fmtMontant(Number(p.montant), p.devise))}</strong></li>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><strong>e-book<span style="color:#6ee7b7">live</span> · Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:22px"><h2 style="color:#0b3b2e;margin:0 0 8px">Votre devis ${esc(quote.numero)}</h2><p>Bonjour ${esc(lead.nom || "")},</p><p>Voici votre devis pour <strong>${esc(lead.entreprise || lead.nom || "votre projet")}</strong> :</p><p style="background:#faf8f2;border:1px solid #e8dfcc;border-radius:10px;padding:12px 14px"><strong>${esc(quote.description)}</strong><br>Montant total : <strong>${esc(fmtMontant(Number(quote.montant), quote.devise))}</strong>${quote.acompte_pourcentage > 0 && quote.acompte_pourcentage < 100 ? ` · acompte ${quote.acompte_pourcentage} %` : ""}</p><ul>${ech}</ul><p><a href="${esc(url)}" style="display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:bold">Voir et payer mon devis →</a></p><p style="font-size:11px;color:#5b6878">${esc(quote.conditions || "")}<br>Lien valable jusqu'au ${esc(quote.validite ? new Date(quote.validite).toLocaleDateString("fr-FR", { timeZone: "Africa/Casablanca" }) : "—")}.</p><p style="font-size:11px;color:#7c8794">Besoin d'aide ? WhatsApp +212 691 601 509 · bonjour@e-booklive.offboard-hub.com</p></div></div>`;
  return await envoyerEmailResend(lead.email, `Votre devis ${quote.numero} — Studio Agence`, html, `Devis ${quote.numero} : ${fmtMontant(Number(quote.montant), quote.devise)}. Lien : ${url}`);
}

export async function envoyerRelanceDevis(lead: any, quote: any, jours: 3 | 7): Promise<{ ok: boolean; error?: string }> {
  if (!lead?.email) return { ok: false, error: "E-mail du lead manquant." };
  const url = `${BASE_URL}/devis-paiement.html?token=${quote.token}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><strong>Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e">Petit rappel : votre devis ${esc(quote.numero)}</h2><p>Bonjour ${esc(lead.nom || "")},</p><p>Votre devis pour <strong>${esc(quote.description)}</strong> (${esc(fmtMontant(Number(quote.montant), quote.devise))}) est toujours disponible. ${jours === 3 ? "Nous n'avons pas encore reçu votre paiement." : "Sans réponse de votre part, le lien reste ouvert quelques jours encore."}</p><p><a href="${esc(url)}" style="display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:bold">Finaliser mon devis →</a></p><p style="font-size:11px;color:#7c8794">Une question ? WhatsApp +212 691 601 509. — Studio Agence</p></div></div>`;
  return await envoyerEmailResend(lead.email, `Rappel devis ${quote.numero} — Studio Agence`, html, `Rappel : votre devis ${quote.numero} est en attente. ${url}`);
}

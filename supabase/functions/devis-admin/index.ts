// devis-admin — admin RDV & devis : configuration Cal.com, création/envoi de devis, paiements, reçus, funnel.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant, estAdminUtilisateur } from "../_shared/supabase.ts";
import { consommerQuota } from "../_shared/rate-limit.ts";
import {
  BASE_URL, DEVISES, PASSERELLES, echeancesDevis, prochainNumeroDevis, preparerPaiementDevis,
  envoyerEmailDevis, confirmerPaiementDevis, urlSigneeFacture, fmtMontant, genererPdfRecu, envoyerEmailResend,
} from "../_shared/devis.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SELECT_QUOTE = "*, lead:leads(id,nom,entreprise,email,telephone,statut,notes_admin), payments:quote_payments(id,type,montant,devise,passerelle,statut,checkout_url,checkout_token,paid_at,provider_ref,created_at), invoices:invoices(id,numero,type,montant,devise,pdf_path,emis_at,payment_id)";

async function config(admin: any) {
  const { data } = await admin.from("admin_settings").select("cle,valeur").in("cle", ["lien_agenda", "conditions_devis", "acompte_pourcentage_defaut", "validite_devis_jours"]);
  const map: Record<string, any> = {};
  for (const r of (data || [])) map[r.cle] = r.valeur;
  return {
    lien_agenda: typeof map.lien_agenda === "string" ? map.lien_agenda : "",
    conditions_devis: typeof map.conditions_devis === "string" ? map.conditions_devis : "",
    acompte_pourcentage_defaut: Number(map.acompte_pourcentage_defaut ?? 50) || 50,
    validite_devis_jours: Number(map.validite_devis_jours ?? 14) || 14,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await utilisateurCourant(req);
    if (!user) return erreur("Connexion requise.", 401);
    if (!(await estAdminUtilisateur(user))) return erreur("Accès réservé à l'administrateur.", 403);
    const admin = adminClient();
    if (!(await consommerQuota(admin, `devis:${user.id}`, 300, 300))) return erreur("Trop de requêtes. Réessayez dans quelques minutes.", 429);
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const params: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(params.action ?? "list").toLowerCase();
    const audit = async (act: string, cible: string | null, details: Record<string, any> = {}) => {
      await admin.from("audit_log").insert({ client_id: null, user_id: user.id, action: act, cible, details });
    };

    if (action === "config") return json({ success: true, config: await config(admin) });

    if (action === "set_config") {
      const patch: Record<string, any> = {};
      if (params.lien_agenda !== undefined) {
        const l = String(params.lien_agenda ?? "").trim().slice(0, 500);
        if (l && !/^https:\/\/([a-z0-9-]+\.)*(cal\.com|calendly\.com)\//i.test(l)) return erreur("Lien agenda invalide : utilisez un lien HTTPS cal.com ou calendly.com.", 400);
        patch.lien_agenda = l;
      }
      if (params.conditions_devis !== undefined) patch.conditions_devis = String(params.conditions_devis).slice(0, 2000);
      if (params.acompte_pourcentage_defaut !== undefined) {
        const p = Math.round(Number(params.acompte_pourcentage_defaut));
        if (!isFinite(p) || p < 0 || p > 100) return erreur("Acompte par défaut entre 0 et 100.", 400);
        patch.acompte_pourcentage_defaut = p;
      }
      if (params.validite_devis_jours !== undefined) {
        const d = Math.round(Number(params.validite_devis_jours));
        if (!isFinite(d) || d < 1 || d > 90) return erreur("Validité entre 1 et 90 jours.", 400);
        patch.validite_devis_jours = d;
      }
      if (!Object.keys(patch).length) return erreur("Rien à enregistrer.", 400);
      for (const [cle, val] of Object.entries(patch)) {
        await admin.from("admin_settings").upsert({ cle, valeur: val as any, updated_at: new Date().toISOString() }, { onConflict: "cle" });
      }
      await audit("admin_config_devis", "admin_settings", patch);
      return json({ success: true, config: await config(admin), message: "Réglages enregistrés." });
    }

    if (action === "stats") {
      const [{ data: quotes }, { data: payments }, { data: appts }, { data: leads }, { data: invs }] = await Promise.all([
        admin.from("quotes").select("id,statut,montant,devise,created_at,paye_at"),
        admin.from("quote_payments").select("id,statut,montant,type,devise"),
        admin.from("appointments").select("id,statut,date"),
        admin.from("leads").select("id,statut"),
        admin.from("invoices").select("id,pdf_path"),
      ]);
      const byStatut: Record<string, number> = { brouillon: 0, envoye: 0, paye: 0, expire: 0 };
      for (const q of (quotes || [])) byStatut[String(q.statut)] = (byStatut[String(q.statut)] || 0) + 1;
      let encaisse = 0, enAttente = 0, encaisseParDevise: Record<string, number> = {};
      for (const p of (payments || [])) {
        if (p.statut === "paid") { encaisse += Number(p.montant || 0); const d = String(p.devise || ""); encaisseParDevise[d] = (encaisseParDevise[d] || 0) + Number(p.montant || 0); }
        else if (p.statut === "pending") enAttente += Number(p.montant || 0);
      }
      const rdv: Record<string, number> = { planifie: 0, effectue: 0, annule: 0 };
      for (const a of (appts || [])) rdv[String(a.statut)] = (rdv[String(a.statut)] || 0) + 1;
      return json({ success: true, stats: {
        leads: (leads || []).length, rdv, rdv_total: (appts || []).length,
        devis_total: (quotes || []).length, byStatut, encaisse, enAttente, encaisseParDevise,
        devis_payes: byStatut.paye || 0, devis_envoyes: byStatut.envoye || 0, recus: (invs || []).filter((i: any) => !!i.pdf_path).length,
      } });
    }

    if (action === "leads") {
      const q = String(params.q ?? "").trim().slice(0, 80).replace(/[,()%*\\]/g, " ").trim();
      let query = admin.from("leads").select("id,nom,entreprise,email,telephone,statut,source,created_at").order("created_at", { ascending: false }).limit(200);
      if (q) query = query.or(`nom.ilike.%${q}%,entreprise.ilike.%${q}%,email.ilike.%${q}%`);
      const { data, error } = await query;
      if (error) return erreur("Lecture des leads impossible.", 500);
      return json({ success: true, leads: data || [] });
    }

    if (action === "appointments") {
      const { data, error } = await admin.from("appointments").select("id,lead_id,date,statut,source,external_event_id,notes,created_at,lead:leads(id,nom,entreprise,email,telephone,statut)").order("date", { ascending: false }).limit(200);
      if (error) return erreur("Lecture des rendez-vous impossible.", 500);
      return json({ success: true, appointments: data || [] });
    }

    if (action === "appointment_update") {
      const id = String(params.id ?? "").trim();
      if (!UUID.test(id)) return erreur("Rendez-vous introuvable.", 400);
      const statut = String(params.statut ?? "").trim();
      if (!["planifie", "effectue", "annule"].includes(statut)) return erreur("Statut de rendez-vous invalide.", 400);
      const { data: appt } = await admin.from("appointments").select("id,lead_id,date,statut,source,notes,lead:leads(id,nom,entreprise,email,statut)").eq("id", id).maybeSingle();
      if (!appt) return erreur("Rendez-vous introuvable.", 404);
      const patchRdv: Record<string, any> = { statut, updated_at: new Date().toISOString() };
      if (statut === "planifie" && String(appt.notes || "").startsWith("Demande de créneau — à confirmer")) {
        patchRdv.notes = String(appt.notes || "").replace("Demande de créneau — à confirmer", "Rendez-vous confirmé");
      }
      await admin.from("appointments").update(patchRdv).eq("id", id);
      let dateFr = appt.date;
      try { dateFr = new Date(appt.date).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca", dateStyle: "full", timeStyle: "short" }); } catch (_) {}
      const lead = (appt as any).lead || null;
      if (lead?.id) {
        if (statut === "annule" && lead.statut === "rdv_planifie") await admin.from("leads").update({ statut: "contacte" }).eq("id", lead.id);
        if (statut === "planifie" && lead.statut === "contacte") await admin.from("leads").update({ statut: "rdv_planifie" }).eq("id", lead.id);
      }
      let email: { ok: boolean; error?: string } = { ok: false, error: "pas d'e-mail" };
      if (lead?.email) {
        const sujet = statut === "planifie" ? `Votre rendez-vous Studio Agence est confirmé — ${dateFr}` : statut === "annule" ? `Votre rendez-vous Studio Agence est annulé` : `Merci pour votre rendez-vous Studio Agence`;
        const intro = statut === "planifie" ? "Votre rendez-vous est <strong>confirmé</strong>." : statut === "annule" ? "Votre rendez-vous a été <strong>annulé</strong>." : "Merci d’avoir échangé avec nous.";
        const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><strong>e-book<span style="color:#6ee7b7">live</span> · Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e">${statut === "planifie" ? "Rendez-vous confirmé ✅" : statut === "annule" ? "Rendez-vous annulé" : "Merci !"}</h2><p>Bonjour ${String(lead.nom || "").replace(/[<>&]/g, "")},</p><p>${intro}</p><p style="background:#faf8f2;border:1px solid #e8dfcc;border-radius:10px;padding:11px 13px"><strong>Créneau :</strong> ${String(dateFr).replace(/[<>&]/g, "")}<br><strong>Objet :</strong> ${String(appt.notes || "Rendez-vous Studio Agence").replace(/[<>&]/g, "").slice(0, 160)}</p><p>${statut === "planifie" ? "Nous vous appelons ou vous envoyons le lien de visio à ce créneau. Une question ? WhatsApp +212 691 601 509." : statut === "annule" ? "Vous pouvez proposer un nouveau créneau ici : https://e-booklive.offboard-hub.com/studio-agence/rendez-vous" : "Nous restons à votre disposition : WhatsApp +212 691 601 509."}</p><p style="font-size:11px;color:#7c8794">— Studio Agence</p></div></div>`;
        email = await envoyerEmailResend(lead.email, sujet, html);
      }
      await audit("admin_rdv_" + statut, id, { email: lead?.email || null, email_ok: email.ok });
      const labels: Record<string, string> = { planifie: "Rendez-vous confirmé", annule: "Rendez-vous annulé", effectue: "Rendez-vous marqué effectué" };
      return json({ success: true, statut, email_sent: email.ok, email_error: email.ok ? null : email.error, message: labels[statut] + (email.ok ? " — e-mail envoyé au client." : " — e-mail non envoyé.") });
    }

    if (action === "list") {
      const { data, error } = await admin.from("quotes").select(SELECT_QUOTE).order("created_at", { ascending: false }).limit(300);
      if (error) { console.error("devis-admin list:", error.message); return erreur("Lecture des devis impossible.", 500); }
      let items = data || [];
      const st = String(params.statut ?? "").trim();
      if (st) items = items.filter((q: any) => q.statut === st);
      const q = String(params.q ?? "").trim().toLowerCase();
      if (q) items = items.filter((x: any) => [x.numero, x.lead?.nom, x.lead?.entreprise, x.lead?.email, x.description].some((v) => String(v || "").toLowerCase().includes(q)));
      return json({ success: true, quotes: items });
    }

    if (action === "get") {
      const id = String(params.id ?? "").trim();
      if (!UUID.test(id)) return erreur("Devis introuvable.", 400);
      const { data, error } = await admin.from("quotes").select(SELECT_QUOTE).eq("id", id).maybeSingle();
      if (error || !data) return erreur("Devis introuvable.", 404);
      const urls: Record<string, string> = {};
      for (const inv of ((data as any).invoices || [])) {
        if (inv.pdf_path) { const u = await urlSigneeFacture(admin, inv.pdf_path, 3600); if (u) urls[inv.id] = u; }
      }
      return json({ success: true, quote: data, invoice_urls: urls });
    }

    if (action === "create_quote") {
      const leadId = String(params.lead_id ?? "").trim();
      if (!UUID.test(leadId)) return erreur("Choisissez un lead.", 400);
      const { data: lead } = await admin.from("leads").select("id,nom,entreprise,email,statut").eq("id", leadId).maybeSingle();
      if (!lead) return erreur("Lead introuvable.", 404);
      const description = String(params.description ?? "").trim().slice(0, 1500);
      if (description.length < 3) return erreur("Décrivez la prestation.", 400);
      const montant = Math.round(Number(params.montant) * 100) / 100;
      if (!isFinite(montant) || montant <= 0 || montant > 10000000) return erreur("Montant invalide.", 400);
      const devise = String(params.devise ?? "MAD").trim().toUpperCase();
      if (!DEVISES.includes(devise as any)) return erreur("Devise non supportée.", 400);
      const passerelle = PASSERELLES[devise];
      const acompte = Math.max(0, Math.min(100, Math.round(Number(params.acompte_pourcentage) || 0)));
      const zone = String(params.zone ?? "").trim().toUpperCase().slice(0, 60) || (devise === "FCFA" || devise === "XOF" ? "SN" : "MA");
      const cfg = await config(admin);
      const conditions = String(params.conditions ?? cfg.conditions_devis ?? "").slice(0, 2000);
      const validiteJours = Math.max(1, Math.min(90, Math.round(Number(params.validite_jours) || cfg.validite_devis_jours || 14)));
      const optionIds = Array.isArray(params.option_ids) ? params.option_ids.filter((x: any) => UUID.test(String(x))) : [];
      const numero = await prochainNumeroDevis(admin);
      const { data: quote, error } = await admin.from("quotes").insert({
        numero, lead_id: lead.id, description, montant, devise, zone, passerelle, option_ids: optionIds,
        acompte_pourcentage: acompte, conditions, validite: new Date(Date.now() + validiteJours * 86400000).toISOString(),
        statut: "brouillon", created_by: user.id,
      }).select(SELECT_QUOTE).single();
      if (error) { console.error("create_quote:", error.message); return erreur("Création du devis impossible.", 500); }
      await audit("admin_devis_cree", quote.id, { numero, montant, devise, acompte, lead: lead.email });
      return json({ success: true, quote, message: "Devis créé en brouillon." });
    }

    if (action === "send_quote") {
      const id = String(params.id ?? "").trim();
      if (!UUID.test(id)) return erreur("Devis introuvable.", 400);
      const { data: quote } = await admin.from("quotes").select("*").eq("id", id).maybeSingle();
      if (!quote) return erreur("Devis introuvable.", 404);
      if (quote.statut === "paye") return erreur("Ce devis est déjà payé.", 409);
      if (quote.statut === "expire") return erreur("Ce devis est expiré : créez-en un nouveau.", 409);
      const { data: lead } = await admin.from("leads").select("*").eq("id", quote.lead_id).maybeSingle();
      if (!lead) return erreur("Lead introuvable.", 404);
      const echeances = echeancesDevis(Number(quote.montant), Number(quote.acompte_pourcentage));
      for (const e of echeances) {
        await admin.from("quote_payments").upsert({ quote_id: quote.id, type: e.type, montant: e.montant, devise: quote.devise, passerelle: quote.passerelle, statut: "pending" }, { onConflict: "quote_id,type", ignoreDuplicates: true });
      }
      const { data: paiements } = await admin.from("quote_payments").select("*").eq("quote_id", quote.id).order("created_at", { ascending: true });
      const premier = (paiements || []).find((p: any) => p.statut === "pending");
      let prep: any = null;
      if (premier) prep = await preparerPaiementDevis(admin, quote, lead, premier);
      const maintenant = new Date();
      const validite = quote.validite && new Date(quote.validite).getTime() > maintenant.getTime() ? quote.validite : new Date(maintenant.getTime() + 14 * 86400000).toISOString();
      const lien = `${BASE_URL}/devis-paiement.html?token=${quote.token}`;
      const { data: maj, error: majErr } = await admin.from("quotes").update({
        statut: "envoye", envoye_at: quote.envoye_at || maintenant.toISOString(), validite, lien_paiement: lien,
      }).eq("id", quote.id).select(SELECT_QUOTE).single();
      if (majErr) { console.error("send_quote update:", majErr.message); return erreur("Envoi impossible.", 500); }
      let email = { ok: false, error: "e-mail non tenté" } as { ok: boolean; error?: string };
      if (!lead.email) email = { ok: false, error: "E-mail du lead manquant." };
      else email = await envoyerEmailDevis(lead, maj, paiements || []);
      await audit("admin_devis_envoye", quote.id, { numero: quote.numero, email_ok: email.ok, payment_provider: prep?.provider || null, prep_error: prep?.ok === false ? prep.error : null });
      return json({ success: true, quote: maj, payment_link: lien, email, payment_prepare: prep?.ok === false ? { ok: false, error: prep.error } : { ok: true, provider: prep?.provider || null }, message: "Devis envoyé." });
    }

    if (action === "confirmer_paiement") {
      const paymentId = String(params.payment_id ?? "").trim();
      if (!UUID.test(paymentId)) return erreur("Paiement introuvable.", 400);
      const res = await confirmerPaiementDevis(admin, paymentId, { providerRef: String(params.provider_ref ?? "").trim() || null, manuel: true });
      if (!res.ok) return erreur(res.error || "Confirmation impossible.", 500);
      await audit("admin_paiement_devis_manuel", paymentId, { quote_id: res.quote_id, type: res.type, full: res.full });
      return json({ success: true, ...res, message: res.already ? "Paiement déjà confirmé." : "Paiement confirmé manuellement." });
    }

    if (action === "cancel_quote") {
      const id = String(params.id ?? "").trim();
      if (!UUID.test(id)) return erreur("Devis introuvable.", 400);
      const { data: quote } = await admin.from("quotes").select("id,statut,numero").eq("id", id).maybeSingle();
      if (!quote) return erreur("Devis introuvable.", 404);
      if (quote.statut === "paye") return erreur("Un devis payé ne peut pas être annulé.", 409);
      await admin.from("quotes").update({ statut: "expire" }).eq("id", id);
      await audit("admin_devis_annule", id, { numero: quote.numero });
      return json({ success: true, message: "Devis marqué expiré." });
    }

    if (action === "regenerer_recu") {
      const invId = String(params.invoice_id ?? "").trim();
      if (!UUID.test(invId)) return erreur("Reçu introuvable.", 400);
      const { data: inv } = await admin.from("invoices").select("*, quote:quotes(id,numero,description,lead_id)").eq("id", invId).maybeSingle();
      if (!inv) return erreur("Reçu introuvable.", 404);
      const { data: lead } = await admin.from("leads").select("nom,entreprise,email").eq("id", (inv as any).quote?.lead_id || inv.lead_id).maybeSingle();
      const { data: pay } = inv.payment_id ? await admin.from("quote_payments").select("provider_ref").eq("id", inv.payment_id).maybeSingle() : { data: null };
      try {
        const bytes = await genererPdfRecu({ factureNumero: inv.numero, quoteNumero: (inv as any).quote?.numero || "—", type: inv.type || "unique", montant: Number(inv.montant), devise: inv.devise, lead: lead || { nom: inv.client_nom, entreprise: inv.client_nom, email: inv.client_email }, description: (inv as any).quote?.description || "Prestation Studio Agence", paymentRef: pay?.provider_ref || null, date: new Date(inv.emis_at || Date.now()) });
        const chemin = `recus/${(inv as any).quote?.numero || "divers"}/${inv.numero}.pdf`;
        const { error: upErr } = await admin.storage.from("factures").upload(chemin, bytes, { contentType: "application/pdf", upsert: true });
        if (upErr) return erreur("Upload du reçu impossible : " + upErr.message, 500);
        await admin.from("invoices").update({ pdf_path: chemin, details: { ...(inv.details || {}), pdf_error: null, regenerated_at: new Date().toISOString() } }).eq("id", inv.id);
        await audit("admin_recu_regenere", inv.id, { numero: inv.numero });
        return json({ success: true, pdf_path: chemin, message: "Reçu régénéré." });
      } catch (e) { return erreur("Génération du reçu impossible : " + String(e instanceof Error ? e.message : e), 500); }
    }

    if (action === "invoice_url") {
      const invId = String(params.invoice_id ?? "").trim();
      if (!UUID.test(invId)) return erreur("Reçu introuvable.", 400);
      const { data: inv } = await admin.from("invoices").select("id,pdf_path,numero").eq("id", invId).maybeSingle();
      if (!inv) return erreur("Reçu introuvable.", 404);
      if (!inv.pdf_path) return erreur("PDF indisponible pour ce reçu.", 404);
      const u = await urlSigneeFacture(admin, inv.pdf_path, 3600);
      if (!u) return erreur("Lien du reçu indisponible.", 500);
      return json({ success: true, url: u, numero: inv.numero });
    }

    return erreur("Action inconnue.", 400);
  } catch (e) {
    console.error("devis-admin:", e);
    return erreur("Erreur interne devis.", 500);
  }
});

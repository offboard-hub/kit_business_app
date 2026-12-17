// admin-tickets — support : liste des tickets, réponses admin (e-mail client), statut.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant, estAdminUtilisateur } from "../_shared/supabase.ts";
import { consommerQuota } from "../_shared/rate-limit.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE = (Deno.env.get("SITE_URL") ?? "https://e-booklive.offboard-hub.com").replace(/\/+$/, "");

async function envoyerEmail(to: string, sujet: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const cle = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM_EMAIL") ?? "Studio Agence <bonjour@e-booklive.offboard-hub.com>").trim();
  if (!cle || !to) return { ok: false, error: "Resend non configuré ou e-mail manquant." };
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cle }, body: JSON.stringify({ from, to: [to], subject: sujet, html }), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { ok: false, error: `Resend ${r.status}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e instanceof Error ? e.message : e) }; }
}
function esc(v: unknown): string { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); }

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await utilisateurCourant(req);
    if (!user) return erreur("Connexion requise.", 401);
    if (!(await estAdminUtilisateur(user))) return erreur("Accès réservé à l'administrateur.", 403);
    const admin = adminClient();
    if (!(await consommerQuota(admin, `admin:${user.id}`, 120, 300))) return erreur("Trop de requêtes. Réessayez dans quelques minutes.", 429);
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const p: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(p.action ?? "list").toLowerCase();
    const audit = async (act: string, cible: string | null, details: Record<string, any> = {}) => { await admin.from("audit_log").insert({ client_id: null, user_id: user.id, action: act, cible, details }); };

    if (action === "list") {
      const { data: tickets, error } = await admin.from("tickets").select("id,client_id,user_id,sujet,message,statut,priorite,created_at,updated_at").order("updated_at", { ascending: false }).limit(200);
      if (error) return erreur("Lecture des tickets impossible.", 500);
      const ids = (tickets || []).map((t: any) => t.id);
      const clientIds = [...new Set((tickets || []).map((t: any) => t.client_id))];
      const [repR, tenR, profR] = await Promise.all([
        ids.length ? admin.from("ticket_replies").select("id,ticket_id,auteur,message,created_at,user_id").in("ticket_id", ids).order("created_at", { ascending: true }) : Promise.resolve({ data: [] }),
        clientIds.length ? admin.from("agence_tenants").select("id,nom_entreprise,email").in("id", clientIds) : Promise.resolve({ data: [] }),
        ids.length ? admin.from("profiles").select("id,email,prenom").in("id", [...new Set((tickets || []).map((t: any) => t.user_id).filter(Boolean))]) : Promise.resolve({ data: [] }),
      ]);
      const tmap = new Map((tenR.data || []).map((t: any) => [t.id, t]));
      const pmap = new Map((profR.data || []).map((x: any) => [x.id, x]));
      const replies = repR.data || [];
      const out = (tickets || []).map((t: any) => ({
        ...t, client: tmap.get(t.client_id) || null,
        demandeur: pmap.get(t.user_id) || null,
        replies: replies.filter((r: any) => r.ticket_id === t.id),
      }));
      return json({ success: true, tickets: out });
    }

    if (action === "reply") {
      const id = String(p.id ?? "").trim(); const message = String(p.message ?? "").trim().slice(0, 4000);
      if (!UUID.test(id)) return erreur("Ticket introuvable.", 400);
      if (message.length < 2) return erreur("Écrivez une réponse.", 400);
      const { data: ticket } = await admin.from("tickets").select("id,client_id,user_id,sujet,statut,message").eq("id", id).maybeSingle();
      if (!ticket) return erreur("Ticket introuvable.", 404);
      const { data: reply, error } = await admin.from("ticket_replies").insert({ ticket_id: id, client_id: ticket.client_id, user_id: user.id, auteur: "admin", message }).select("id,ticket_id,auteur,message,created_at,user_id").single();
      if (error) { console.error("admin-tickets reply:", error.message); return erreur("Enregistrement de la réponse impossible.", 500); }
      await admin.from("tickets").update({ statut: "en_cours", updated_at: new Date().toISOString() }).eq("id", id);
      let email = { ok: false, error: "destinataire introuvable" } as { ok: boolean; error?: string };
      let to = "";
      if (ticket.user_id) { const { data: prof } = await admin.from("profiles").select("email").eq("id", ticket.user_id).maybeSingle(); if (prof?.email) to = prof.email; }
      if (!to) { const { data: ten } = await admin.from("agence_tenants").select("email").eq("id", ticket.client_id).maybeSingle(); if (ten?.email) to = ten.email; }
      if (to) {
        const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0e1a2b;line-height:1.6"><div style="background:#0b3b2e;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><strong>e-book<span style="color:#6ee7b7">live</span> · Studio Agence</strong></div><div style="border:1px solid #e8dfcc;border-top:0;border-radius:0 0 12px 12px;padding:20px"><h2 style="color:#0b3b2e">Réponse à votre ticket</h2><p><strong>${esc(ticket.sujet)}</strong></p><p style="background:#faf8f2;border:1px solid #e8dfcc;border-radius:10px;padding:11px 13px;white-space:pre-wrap">${esc(message)}</p><p><a href="${BASE}/app/" style="display:inline-block;background:#0f5c44;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:bold">Voir dans Mon espace →</a></p><p style="font-size:11px;color:#7c8794">Vous pouvez répondre directement depuis l’onglet Aide de votre espace. — Studio Agence</p></div></div>`;
        email = await envoyerEmail(to, `Réponse à votre ticket — ${ticket.sujet}`.slice(0, 160), html);
      }
      await audit("admin_ticket_reply", id, { email_ok: email.ok });
      return json({ success: true, reply, email_sent: email.ok, email_error: email.ok ? null : email.error, message: email.ok ? "Réponse envoyée — e-mail client parti." : "Réponse enregistrée — e-mail non envoyé." });
    }

    if (action === "status") {
      const id = String(p.id ?? "").trim(); const statut = String(p.statut ?? "");
      if (!UUID.test(id)) return erreur("Ticket introuvable.", 400);
      if (!["ouvert", "en_cours", "ferme"].includes(statut)) return erreur("Statut invalide.", 400);
      await admin.from("tickets").update({ statut, updated_at: new Date().toISOString() }).eq("id", id);
      await audit("admin_ticket_statut", id, { statut });
      return json({ success: true, statut, message: statut === "ferme" ? "Ticket fermé." : statut === "en_cours" ? "Ticket repris en cours." : "Ticket rouvert." });
    }

    return erreur("Action inconnue.", 400);
  } catch (e) {
    console.error("admin-tickets:", e);
    return erreur("Erreur interne tickets.", 500);
  }
});

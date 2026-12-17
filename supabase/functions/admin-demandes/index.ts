// admin-demandes — back-office admin : demandes liste d'attente, intérêt par option, seuil, notes, CSV.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant, estAdminUtilisateur } from "../_shared/supabase.ts";
import { dateMaroc } from "../_shared/telegram.ts";

const BUDGETS = ["<500", "500-1500", "1500-3000", ">3000"];
const STATUTS = ["nouveau", "contacte", "converti"];
const SELECT = "id,created_at,lead_id,email,nom,entreprise,telephone,option_id,budget_mensuel,message,consentement,statut,ip_hash,source,byok,notes_admin,contacted_at,converted_at,option:catalog_items(id,nom,agent,niveau,ordre),lead:leads(id,statut,email,notes_admin)";

function filtres(b: Record<string, any>) {
  const f: Record<string, any> = {};
  const statut = String(b.statut ?? "").trim();
  if (STATUTS.includes(statut)) f.statut = statut;
  const option = String(b.option_id ?? "").trim();
  if (/^[0-9a-f-]{36}$/i.test(option)) f.option_id = option;
  const budget = String(b.budget ?? "").trim();
  if (BUDGETS.includes(budget)) f.budget = budget;
  const byok = String(b.byok ?? "").trim();
  if (byok === "1" || byok === "0") f.byok = byok === "1";
  const q = String(b.q ?? "").trim().slice(0, 80).replace(/[,()%*\\]/g, " ").trim();
  if (q) f.q = q;
  for (const k of ["from", "to"]) {
    const v = String(b[k] ?? "").trim();
    if (v && isFinite(Date.parse(v))) f[k] = new Date(v).toISOString();
  }
  return f;
}

function appliquerFiltres(query: any, f: Record<string, any>) {
  if (f.statut) query = query.eq("statut", f.statut);
  if (f.option_id) query = query.eq("option_id", f.option_id);
  if (f.budget) query = query.eq("budget_mensuel", f.budget);
  if (f.byok !== undefined) query = query.eq("byok", f.byok);
  if (f.from) query = query.gte("created_at", f.from);
  if (f.to) query = query.lte("created_at", f.to);
  if (f.q) {
    const q = f.q.replace(/'/g, "''");
    query = query.or(`nom.ilike.%${q}%,entreprise.ilike.%${q}%,email.ilike.%${q}%,telephone.ilike.%${q}%`);
  }
  return query;
}

function csvCell(v: any): string {
  let s = v === null || v === undefined ? "" : String(v);
  s = s.replace(/\r?\n/g, " ").replace(/"/g, '""');
  return /[;"\r\n]/.test(s) ? `"${s}"` : s;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await utilisateurCourant(req);
    if (!user) return erreur("Connexion requise.", 401);
    if (!(await estAdminUtilisateur(user))) return erreur("Accès réservé à l'administrateur.", 403);
    const admin = adminClient();
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const params: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(params.action ?? "list").toLowerCase();
    const f = filtres(params);

    if (action === "list") {
      const limit = Math.min(100, Math.max(1, Number(params.limit) || 50));
      const offset = Math.max(0, Number(params.offset) || 0);
      let query = admin.from("waitlist_options").select(SELECT, { count: "exact" });
      query = appliquerFiltres(query, f).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
      const { data, error, count } = await query;
      if (error) { console.error("admin-demandes list:", error.message); return erreur("Lecture des demandes impossible.", 500); }
      return json({ success: true, items: data || [], total: count || 0, limit, offset, filtres: f });
    }

    if (action === "stats") {
      const [{ data: rows }, { data: cat }, { data: seuilRow }] = await Promise.all([
        admin.from("waitlist_options").select("id,option_id,statut,byok,budget_mensuel,created_at").limit(5000),
        admin.from("catalog_items").select("id,nom,agent,niveau,ordre").eq("niveau", "sur_mesure").order("ordre", { ascending: true }),
        admin.from("admin_settings").select("valeur").eq("cle", "seuil_interet").maybeSingle(),
      ]);
      const seuil = Math.max(1, Number(seuilRow?.valeur ?? 10) || 10);
      const { debutUtc } = dateMaroc();
      const byStatut: Record<string, number> = { nouveau: 0, contacte: 0, converti: 0 };
      const parOption: Record<string, { count: number; today: number }> = {};
      const parBudget: Record<string, number> = {}; let today = 0, byok = 0;
      for (const r of (rows || [])) {
        const st = String(r.statut || "nouveau"); byStatut[st] = (byStatut[st] || 0) + 1;
        const oid = String(r.option_id); parOption[oid] = parOption[oid] || { count: 0, today: 0 };
        parOption[oid].count++;
        if (r.created_at >= debutUtc) { today++; parOption[oid].today++; }
        if (r.byok) byok++;
        const b = String(r.budget_mensuel || "—"); parBudget[b] = (parBudget[b] || 0) + 1;
      }
      const options = (cat || []).map((c: any) => {
        const n = parOption[String(c.id)]?.count || 0;
        const pct = Math.min(100, Math.round((n / seuil) * 100));
        return {
          id: c.id, nom: c.nom, agent: c.agent, ordre: c.ordre, count: n, today: parOption[String(c.id)]?.today || 0,
          seuil, pct, state: n >= seuil ? "atteint" : (n >= Math.ceil(seuil * 0.8) ? "proche" : "en_cours"),
        };
      });
      return json({ success: true, total: (rows || []).length, today, byok, seuil, byStatut, parBudget, options, leads: (rows || []).length });
    }

    if (action === "get") {
      const id = String(params.id ?? "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Demande introuvable.", 400);
      const { data, error } = await admin.from("waitlist_options").select(SELECT).eq("id", id).maybeSingle();
      if (error || !data) return erreur("Demande introuvable.", 404);
      return json({ success: true, item: data });
    }

    if (action === "update") {
      const id = String(params.id ?? "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Demande introuvable.", 400);
      const { data: current } = await admin.from("waitlist_options").select("id,lead_id,statut,notes_admin,contacted_at,converted_at,option:catalog_items(nom)").eq("id", id).maybeSingle();
      if (!current) return erreur("Demande introuvable.", 404);
      const patch: Record<string, any> = {};
      if (body.statut !== undefined) {
        const st = String(body.statut);
        if (!STATUTS.includes(st)) return erreur("Statut invalide.", 400);
        patch.statut = st;
        if (st === "contacte") patch.contacted_at = current.contacted_at || new Date().toISOString();
        if (st === "converti") patch.converted_at = current.converted_at || new Date().toISOString();
        if (st === "nouveau") { patch.contacted_at = null; patch.converted_at = null; }
      }
      if (body.notes_admin !== undefined) patch.notes_admin = String(body.notes_admin).slice(0, 4000);
      if (!Object.keys(patch).length) return erreur("Rien à mettre à jour.", 400);
      const { data: updated, error } = await admin.from("waitlist_options").update(patch).eq("id", id).select(SELECT).single();
      if (error) { console.error("admin-demandes update:", error.message); return erreur("Mise à jour impossible.", 500); }
      // Synchroniser la fiche lead (statut + notes) — le funnel RDV/devis utilisera le lead ensuite.
      const leadId = (updated as any)?.lead?.id || current.lead_id;
      if (leadId) {
        const leadPatch: Record<string, any> = {};
        if (body.notes_admin !== undefined) leadPatch.notes_admin = patch.notes_admin;
        if (patch.statut) {
          const { data: lead } = await admin.from("leads").select("statut").eq("id", leadId).maybeSingle();
          const ls = String(lead?.statut || "nouveau");
          if (patch.statut === "contacte" && ["nouveau", "contacte"].includes(ls)) leadPatch.statut = "contacte";
          if (patch.statut === "converti" && ["nouveau", "contacte", "rdv_planifie"].includes(ls)) leadPatch.statut = "rdv_planifie";
          if (patch.statut === "nouveau" && ["contacte", "rdv_planifie"].includes(ls)) leadPatch.statut = "nouveau";
        }
        if (Object.keys(leadPatch).length) await admin.from("leads").update(leadPatch).eq("id", leadId);
      }
      await admin.from("audit_log").insert({ client_id: null, user_id: user.id, action: "admin_demande_update", cible: id, details: { statut: patch.statut || null, notes: body.notes_admin !== undefined, option: (current as any)?.option?.nom || null } });
      // Re-lire après la synchro lead pour renvoyer le statut/notes lead à jour.
      const { data: frais } = await admin.from("waitlist_options").select(SELECT).eq("id", id).maybeSingle();
      return json({ success: true, item: frais || updated, message: "Demande mise à jour." });
    }

    if (action === "set_seuil") {
      const seuil = Math.round(Number(params.seuil));
      if (!isFinite(seuil) || seuil < 1 || seuil > 1000) return erreur("Le seuil doit être un entier entre 1 et 1000.", 400);
      await admin.from("admin_settings").upsert({ cle: "seuil_interet", valeur: seuil, updated_at: new Date().toISOString() }, { onConflict: "cle" });
      // Créer les alertes seuil pour les options déjà au-dessus (sans doublon).
      const [{ data: rows }, { data: cat }] = await Promise.all([
        admin.from("waitlist_options").select("option_id"),
        admin.from("catalog_items").select("id,nom").eq("niveau", "sur_mesure"),
      ]);
      const counts: Record<string, number> = {};
      for (const r of (rows || [])) counts[String(r.option_id)] = (counts[String(r.option_id)] || 0) + 1;
      for (const c of (cat || [])) {
        const n = counts[String(c.id)] || 0;
        if (n >= seuil) {
          await admin.from("telegram_outbox").upsert({ kind: "seuil_atteint", payload: { option: c.nom, option_id: c.id, count: n, seuil }, dedupe_key: "seuil:" + c.id }, { onConflict: "dedupe_key", ignoreDuplicates: true });
        }
      }
      await admin.from("audit_log").insert({ client_id: null, user_id: user.id, action: "admin_seuil_update", cible: "seuil_interet", details: { seuil } });
      return json({ success: true, seuil, message: "Seuil d'intérêt enregistré." });
    }

    if (action === "export") {
      let query = admin.from("waitlist_options").select(SELECT);
      query = appliquerFiltres(query, f).order("created_at", { ascending: false }).limit(5000);
      const { data, error } = await query;
      if (error) return erreur("Export impossible.", 500);
      const head = ["Date (Maroc)", "Option", "Agent", "Nom", "Entreprise", "Email", "Telephone", "Budget (MAD/mois)", "BYOK", "Statut", "Source", "Message", "Notes admin", "Lead", "Statut lead", "ID demande"];
      const lignes = [head.map(csvCell).join(";")];
      for (const r of (data || [])) {
        let date = r.created_at;
        try { date = new Date(r.created_at).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" }); } catch (_) {}
        lignes.push([
          date, (r as any).option?.nom || "", (r as any).option?.agent || "", r.nom || "", r.entreprise || "", r.email || "", r.telephone || "",
          r.budget_mensuel || "", r.byok ? "oui" : "non", r.statut || "", r.source || "", r.message || "", r.notes_admin || "",
          (r as any).lead?.id || r.lead_id || "", (r as any).lead?.statut || "", r.id || "",
        ].map(csvCell).join(";"));
      }
      await admin.from("audit_log").insert({ client_id: null, user_id: user.id, action: "admin_export_csv", cible: "waitlist_options", details: { lignes: Math.max(0, lignes.length - 1), filtres: f } });
      const nom = "demandes-studio-agence-" + new Date().toISOString().slice(0, 10) + ".csv";
      return new Response("\uFEFF" + lignes.join("\r\n") + "\r\n", {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nom}"`, "Cache-Control": "no-store" },
      });
    }

    return erreur("Action inconnue (list|stats|get|update|set_seuil|export).", 400);
  } catch (e) {
    console.error("admin-demandes:", e);
    return erreur("Erreur interne admin.", 500);
  }
});

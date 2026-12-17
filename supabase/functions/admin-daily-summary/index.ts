// admin-daily-summary — résumé quotidien à 18h heure du Maroc (idempotent, envoi Telegram + outbox secours).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { cleCronValide, dateMaroc, envoyerTelegramAdmin } from "../_shared/telegram.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!cleCronValide(req)) return erreur("Accès refusé.", 401);
  try {
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const force = req.method === "POST" ? body.force === true : url.searchParams.get("force") === "1";
    const { date, heure, debutUtc } = dateMaroc();
    if (!force && heure !== 18) return json({ success: true, skipped: true, raison: "hors 18h (Maroc)", heure, date });
    const admin = adminClient();
    const { data: lastRow } = await admin.from("admin_settings").select("valeur").eq("cle", "daily_summary_last_date").maybeSingle();
    const last = typeof lastRow?.valeur === "string" ? lastRow.valeur : (lastRow?.valeur ? String(lastRow.valeur).replace(/"/g, "") : "");
    if (!force && last === date) return json({ success: true, skipped: true, raison: "résumé déjà envoyé aujourd'hui", date });
    const { data: seuilRow } = await admin.from("admin_settings").select("valeur").eq("cle", "seuil_interet").maybeSingle();
    const seuil = Math.max(1, Number(seuilRow?.valeur ?? 10) || 10);
    const [{ data: rows }, { data: cat }] = await Promise.all([
      admin.from("waitlist_options").select("option_id,created_at").order("created_at", { ascending: false }).limit(5000),
      admin.from("catalog_items").select("id,nom,niveau,ordre").eq("niveau", "sur_mesure").order("ordre", { ascending: true }),
    ]);
    const noms = new Map<string, string>((cat || []).map((c: any) => [c.id, c.nom]));
    const aujourdhui = new Map<string, number>(); const total = new Map<string, number>();
    let todayCount = 0;
    for (const r of (rows || [])) {
      const id = String(r.option_id);
      total.set(id, (total.get(id) || 0) + 1);
      if (r.created_at >= debutUtc) { aujourdhui.set(id, (aujourdhui.get(id) || 0) + 1); todayCount++; }
    }
    const options = (cat || []).map((c: any) => ({ id: c.id, nom: c.nom, today: aujourdhui.get(c.id) || 0, total: total.get(c.id) || 0 }));
    const lignes = options.map((o: any) => `• ${o.nom} : ${o.today} aujourd'hui · ${o.total} au total`);
    const seuils = options.map((o: any) => {
      const etat = o.total >= seuil ? "✅ seuil atteint" : (o.total >= Math.ceil(seuil * 0.8) ? "⏳ proche du seuil" : `en cours`);
      return `• ${o.nom} : ${o.total}/${seuil} — ${etat}`;
    });
    const texte = [
      `📊 Résumé quotidien Studio Agence — ${date} (Maroc)`,
      "",
      `🆕 Nouvelles demandes aujourd'hui : ${todayCount}`,
      `📋 Total liste d'attente : ${(rows || []).length}`,
      "",
      "Par option :",
      ...(lignes.length ? lignes : ["• Aucune option Sur mesure active"]),
      "",
      `🎯 Seuil d'intérêt configuré : ${seuil}`,
      ...(seuils.length ? seuils : ["• —"]),
      "",
      "👉 Admin : https://e-booklive.offboard-hub.com/admin",
    ].join("\n");
    const envoi = await envoyerTelegramAdmin(texte);
    if (envoi.ok) {
      if (!force) await admin.from("admin_settings").upsert({ cle: "daily_summary_last_date", valeur: JSON.stringify(date), updated_at: new Date().toISOString() }, { onConflict: "cle" });
      return json({ success: true, sent: true, date, today: todayCount, total: (rows || []).length, message: texte });
    }
    // Échec : file d'attente de secours (notify-admin réessaiera).
    await admin.from("telegram_outbox").insert({ kind: "daily_summary", payload: { text: texte, date }, dedupe_key: "daily_summary:" + date }).select("id").maybeSingle();
    if (!force) await admin.from("admin_settings").upsert({ cle: "daily_summary_last_date", valeur: JSON.stringify(date), updated_at: new Date().toISOString() }, { onConflict: "cle" });
    return json({ success: true, sent: false, queued: true, date, today: todayCount, total: (rows || []).length, error: envoi.error, message: texte });
  } catch (e) {
    console.error("admin-daily-summary:", e);
    return erreur("Erreur interne résumé quotidien.", 500);
  }
});

// devis-relances — relances J+3 / J+7, expiration des devis (heure Maroc), e-mails Resend.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { cleCronValide } from "../_shared/telegram.ts";
import { envoyerRelanceDevis, BASE_URL } from "../_shared/devis.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!cleCronValide(req)) return erreur("Accès refusé.", 401);
  try {
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const dry = body.dry_run === true || url.searchParams.get("dry_run") === "1";
    const admin = adminClient();
    const maintenant = Date.now();
    const { data: quotes, error } = await admin.from("quotes").select("*, lead:leads(nom,entreprise,email)").eq("statut", "envoye").order("envoye_at", { ascending: true }).limit(500);
    if (error) { console.error("devis-relances select:", error.message); return erreur("Lecture des devis impossible.", 500); }
    let j3 = 0, j7 = 0, expires = 0, echecs = 0, ignores = 0;
    const details: Array<Record<string, any>> = [];
    for (const q of (quotes || [])) {
      const lead = (q as any).lead;
      const envoye = q.envoye_at ? Date.parse(q.envoye_at) : NaN;
      if (!isFinite(envoye)) { ignores++; continue; }
      if (q.validite && Date.parse(q.validite) < maintenant) {
        expires++;
        if (!dry) {
          await admin.from("quotes").update({ statut: "expire" }).eq("id", q.id);
          await admin.from("audit_log").insert({ client_id: null, user_id: null, action: "devis_expire_auto", cible: q.id, details: { numero: q.numero } });
        }
        details.push({ numero: q.numero, action: "expire" });
        continue;
      }
      const jours = Math.floor((maintenant - envoye) / 86400000);
      let type: 3 | 7 | null = null;
      if (jours >= 7 && !q.reminder_j7_sent) type = 7;
      else if (jours >= 3 && !q.reminder_j3_sent && !q.reminder_j7_sent) type = 3;
      if (!type) { ignores++; continue; }
      if (dry) {
        if (type === 7) j7++; else j3++;
        details.push({ numero: q.numero, action: type === 7 ? "relance_j7_dry" : "relance_j3_dry", jours, email: lead?.email || null });
        continue;
      }
      const envoi = await envoyerRelanceDevis(lead, q, type);
      if (envoi.ok) {
        if (type === 7) { j7++; await admin.from("quotes").update({ reminder_j7_sent: true, reminder_j3_sent: true }).eq("id", q.id); }
        else { j3++; await admin.from("quotes").update({ reminder_j3_sent: true }).eq("id", q.id); }
        await admin.from("audit_log").insert({ client_id: null, user_id: null, action: "devis_relance_envoyee", cible: q.id, details: { numero: q.numero, jours: type } });
        details.push({ numero: q.numero, action: type === 7 ? "relance_j7" : "relance_j3", jours });
      } else {
        echecs++;
        details.push({ numero: q.numero, action: "echec", jours, error: envoi.error });
      }
    }
    return json({ success: true, dry_run: dry, j3, j7, expires, echecs, ignores, details: details.slice(0, 50), base_url: BASE_URL });
  } catch (e) {
    console.error("devis-relances:", e);
    return erreur("Erreur interne relances.", 500);
  }
});

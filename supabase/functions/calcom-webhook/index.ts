// calcom-webhook — rendez-vous Cal.com : signature HMAC, création/mise à jour du lead + appointment, alerte admin.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signatureValide(corps: string, signature: string | null): Promise<boolean> {
  const secret = (Deno.env.get("CALCOM_WEBHOOK_SECRET") ?? "").trim();
  if (!secret || !signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const attendu = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corps)))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const sig = signature.trim().toLowerCase().replace(/^sha256=/, "");
  if (attendu.length !== sig.length) return false;
  let diff = 0; for (let i = 0; i < attendu.length; i++) diff |= attendu.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  const corps = await req.text();
  const signature = req.headers.get("x-cal-signature-256") ?? req.headers.get("x-calcom-signature-256") ?? req.headers.get("x-cal-signature");
  if (!(await signatureValide(corps, signature))) return erreur("Signature Cal.com invalide.", 401);
  try {
    const evt = JSON.parse(corps) as Record<string, any>;
    const trigger = String(evt.triggerEvent ?? evt.type ?? "");
    const p = (evt.payload ?? evt.data ?? {}) as Record<string, any>;
    if (!["BOOKING_CREATED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED"].includes(trigger)) return json({ received: true, ignored: trigger || "événement inconnu" });
    const admin = adminClient();
    const attendee = (Array.isArray(p.attendees) && p.attendees[0]) || p.attendee || p.booking?.attendees?.[0] || {};
    const email = String(attendee.email ?? p.email ?? p.attendeeEmail ?? "").trim().toLowerCase().slice(0, 160);
    const nom = String(attendee.name ?? p.name ?? p.attendeeName ?? "").trim().slice(0, 90);
    const debut = String(p.startTime ?? p.start ?? p.booking?.startTime ?? "").trim();
    const uid = String(p.uid ?? p.bookingUid ?? p.bookingId ?? p.id ?? p.booking?.uid ?? "").trim().slice(0, 160);
    const eventId = uid ? "cal:" + uid : null;
    const titre = String(p.title ?? p.eventType?.title ?? "Rendez-vous Cal.com").slice(0, 200);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Participant Cal.com sans e-mail valide.", 400);
    const date = debut && isFinite(Date.parse(debut)) ? new Date(debut).toISOString() : null;
    if (!date) return erreur("Date de rendez-vous invalide.", 400);

    let { data: lead } = await admin.from("leads").select("id,nom,entreprise,email,statut").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!lead) {
      const { data: cree, error } = await admin.from("leads").insert({ source: "appointment", email, nom: nom || null, consentement: true, statut: "rdv_planifie", notes_admin: "Réservation Cal.com", lang: "fr" }).select("id,nom,entreprise,email,statut").single();
      if (error) { console.error("calcom-webhook lead:", error.message); return erreur("Création du lead impossible.", 500); }
      lead = cree;
    } else if (lead.statut !== "paye") {
      await admin.from("leads").update({ statut: "rdv_planifie" }).eq("id", lead.id);
    }

    let statut = "planifie";
    let appointmentId: string | null = null;
    if (trigger === "BOOKING_CANCELLED") {
      statut = "annule";
      if (eventId) {
        const { data: appt } = await admin.from("appointments").update({ statut: "annule", updated_at: new Date().toISOString() }).eq("external_event_id", eventId).select("id").maybeSingle();
        appointmentId = appt?.id || null;
      }
      await admin.from("leads").update({ statut: "contacte" }).eq("id", lead.id).eq("statut", "rdv_planifie");
    } else {
      const row = { lead_id: lead.id, date, statut: "planifie", source: "calcom", external_event_id: eventId, notes: titre, updated_at: new Date().toISOString() };
      if (eventId) {
        const { data: appt, error } = await admin.from("appointments").upsert(row, { onConflict: "external_event_id" }).select("id").single();
        if (error) { console.error("calcom-webhook appointment:", error.message); return erreur("Enregistrement du rendez-vous impossible.", 500); }
        appointmentId = appt.id;
      } else {
        const { data: appt, error } = await admin.from("appointments").insert(row).select("id").single();
        if (error) { console.error("calcom-webhook appointment:", error.message); return erreur("Enregistrement du rendez-vous impossible.", 500); }
        appointmentId = appt.id;
      }
    }

    const payload = { appointment_id: appointmentId, lead_id: lead.id, nom: nom || lead.nom || "", entreprise: lead.entreprise || "", email, date, statut, trigger };
    const dedupe = trigger === "BOOKING_CANCELLED" ? `appointment_cancel:${eventId || appointmentId || email + date}` : `appointment:${eventId || appointmentId || email + date}:${date}`;
    await admin.from("telegram_outbox").upsert({ kind: "appointment_new", payload, dedupe_key: dedupe }, { onConflict: "dedupe_key", ignoreDuplicates: true });
    await admin.from("audit_log").insert({ client_id: null, user_id: null, action: "calcom_" + trigger.toLowerCase(), cible: appointmentId || lead.id, details: { email, date, statut, uid: uid || null } });

    // Alerte immédiate (le timer reste en secours).
    const cronKey = (Deno.env.get("RESEARCH_API_KEY") ?? Deno.env.get("CRON_SECRET") ?? "").trim();
    if (cronKey) {
      try { await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admin`, { method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": cronKey }, body: "{}", signal: AbortSignal.timeout(10_000) }); } catch (_) {}
    }
    return json({ received: true, trigger, lead_id: lead.id, appointment_id: appointmentId, statut });
  } catch (e) {
    console.error("calcom-webhook:", e);
    return erreur("Erreur interne Cal.com.", 500);
  }
});

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(b.email ?? "").trim().toLowerCase().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("Renseignez un e-mail valide.", 400);
    const row = {
      nom: String(b.nom ?? "").trim().slice(0, 90) || null,
      email,
      telephone: String(b.telephone ?? "").trim().slice(0, 40) || null,
      entreprise: String(b.entreprise ?? "").trim().slice(0, 120) || null,
      source: String(b.source ?? "studio-agence-packs").trim().slice(0, 80),
      statut: "waitlist",
    };
    const admin = adminClient();
    const { error } = await admin.from("waitlist_meta").insert(row);
    if (error) {
      // doublon éventuel : on répond OK sans révéler
      if (String(error.code) === "23505") return json({ success: true, duplicate: true });
      console.error("agence-waitlist:", error);
      return erreur("Inscription momentanément indisponible.", 500);
    }
    return json({ success: true });
  } catch (e) {
    console.error("agence-waitlist:", e);
    return erreur("Inscription momentanément indisponible.", 500);
  }
});

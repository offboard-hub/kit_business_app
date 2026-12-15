// Diagnostic YouTube — vérifie seulement que les identifiants OAuth permettent
// d'obtenir un jeton Google. Aucune vidéo n'est envoyée.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, json } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const clientId = Deno.env.get("YOUTUBE_CLIENT_ID");
  const clientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET");
  const refreshToken = Deno.env.get("YOUTUBE_REFRESH_TOKEN");
  const configure = !!(clientId && clientSecret && refreshToken);
  if (!configure) {
    return json({
      configured: false,
      token_ok: false,
      missing: [
        !clientId ? "YOUTUBE_CLIENT_ID" : null,
        !clientSecret ? "YOUTUBE_CLIENT_SECRET" : null,
        !refreshToken ? "YOUTUBE_REFRESH_TOKEN" : null,
      ].filter(Boolean),
    });
  }
  try {
    const reponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const donnees = await reponse.json().catch(() => ({}));
    return json({
      configured: true,
      token_ok: reponse.ok && !!donnees.access_token,
      google_status: reponse.status,
    });
  } catch (e) {
    return json({ configured: true, token_ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});

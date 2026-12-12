// Diagnostic / rafraîchissement TikTok — lit l'état ou renouvelle l'access token.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import {
  lireIdentifiantsTiktok,
  rafraichirJetonTiktok,
  enregistrerIdentifiantsTiktok,
} from "../_shared/tiktok.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  try {
    const identifiants = await lireIdentifiantsTiktok();
    if (url.searchParams.get("action") === "refresh") {
      if (!identifiants?.refreshToken) {
        return json({ connected: false, refreshed: false, message: "Refresh token TikTok absent." });
      }
      const jetons = await rafraichirJetonTiktok(identifiants.refreshToken);
      await enregistrerIdentifiantsTiktok({ jetons, openId: identifiants.openId });
      const etat = await lireIdentifiantsTiktok();
      return json({
        connected: true,
        refreshed: true,
        scope: etat?.scope ?? jetons.scope ?? null,
        expires_at: etat?.expiresAt ?? null,
        refresh_expires_at: etat?.refreshExpiresAt ?? null,
      });
    }
    const admin = adminClient();
    const { data, error } = await admin
      .from("tiktok_credentials")
      .select("open_id, scope, expires_at, refresh_expires_at, connected_at")
      .eq("id", "default")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return json({
      connected: !!data?.open_id,
      scope: data?.scope ?? null,
      expires_at: data?.expires_at ?? null,
      refresh_expires_at: data?.refresh_expires_at ?? null,
      connected_at: data?.connected_at ?? null,
    });
  } catch (e) {
    return json({ connected: false, refreshed: false, error: e instanceof Error ? e.message : String(e) });
  }
});

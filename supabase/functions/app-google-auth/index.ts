// app-google-auth — connexion Google (openid email profile uniquement) sans provider Supabase Google.
// Le redirect URI est la racine du site (déjà autorisée dans Google Cloud) ; le state signé
// HMAC distingue ce flux du flux Google OAuth des intégrations (relay /google/callback).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { consommerQuota } from "../_shared/rate-limit.ts";

const BASE = (Deno.env.get("SITE_URL") ?? "https://e-booklive.offboard-hub.com").replace(/\/+$/, "");
const REDIRECT_URI = (Deno.env.get("GOOGLE_LOGIN_REDIRECT_URI") ?? BASE).trim();
const CLIENT_ID = (Deno.env.get("GOOGLE_LOGIN_CLIENT_ID") ?? "").trim();
const CLIENT_SECRET = (Deno.env.get("GOOGLE_LOGIN_CLIENT_SECRET") ?? "").trim();
const STATE_SECRET = (Deno.env.get("GOOGLE_LOGIN_STATE_SECRET") ?? "").trim();
const STATE_PREFIX = "ga.";

function b64url(s: string): string { return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function unb64url(s: string): string { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return atob(s); }
async function hmacHex(texte: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(STATE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(texte));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function creerState(): Promise<string> {
  const payload = b64url(JSON.stringify({ ts: Date.now(), n: crypto.randomUUID() }));
  return STATE_PREFIX + payload + "." + await hmacHex(payload);
}
async function verifierState(state: string): Promise<boolean> {
  if (!state || !state.startsWith(STATE_PREFIX)) return false;
  const reste = state.slice(STATE_PREFIX.length);
  const i = reste.lastIndexOf(".");
  if (i <= 0) return false;
  const payload = reste.slice(0, i); const sig = reste.slice(i + 1);
  if (sig.length !== 64) return false;
  const attendu = await hmacHex(payload);
  let diff = 0; for (let j = 0; j < 64; j++) diff |= attendu.charCodeAt(j) ^ sig.charCodeAt(j);
  if (diff !== 0) return false;
  try {
    const d = JSON.parse(unb64url(payload));
    return typeof d?.ts === "number" && Date.now() - d.ts >= 0 && Date.now() - d.ts < 10 * 60 * 1000;
  } catch (_) { return false; }
}

async function trouverUser(admin: any, email: string): Promise<any | null> {
  try {
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) break;
      const u = data.users.find((x: any) => String(x.email || "").toLowerCase() === email);
      if (u) return u;
      if (data.users.length < 200) break;
    }
  } catch (e) { console.error("app-google-auth listUsers:", e); }
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    let body: Record<string, any> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    const p: Record<string, any> = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const action = String(p.action ?? "start").toLowerCase();
    const ip = String(req.headers.get("x-forwarded-for") ?? req.headers.get("cf-connecting-ip") ?? "unknown").split(",")[0].trim().slice(0, 80);
    if (!(await consommerQuota(adminClient(), `google:${ip}`, 30, 600))) return erreur("Trop de tentatives de connexion. Réessayez dans quelques minutes.", 429);
    if (!CLIENT_ID || !CLIENT_SECRET || !STATE_SECRET) return erreur("Connexion Google non configurée (identifiants manquants).", 503);

    if (action === "start") {
      const state = await creerState();
      const q = new URLSearchParams({
        client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code",
        scope: "openid email profile", state, access_type: "online", prompt: "select_account",
      });
      return json({ success: true, url: "https://accounts.google.com/o/oauth2/v2/auth?" + q.toString() });
    }

    if (action === "callback") {
      const code = String(p.code ?? "").trim();
      const state = String(p.state ?? "").trim();
      if (!code) return erreur("Code Google manquant.", 400);
      if (!(await verifierState(state))) return erreur("Session de connexion Google invalide ou expirée. Réessayez.", 400);
      // 1) Échange du code (client_secret reste côté serveur).
      const tr = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }).toString(),
        signal: AbortSignal.timeout(20_000),
      });
      const tj = await tr.json().catch(() => ({}));
      if (!tr.ok || !tj?.id_token) {
        console.error("app-google-auth token:", tr.status, String(tj?.error || "").slice(0, 80));
        return erreur("Connexion Google refusée (échange du code). Vérifiez l’URL de redirection dans Google Cloud : " + REDIRECT_URI, 400);
      }
      // 2) Vérification de l'ID token via tokeninfo (signature, audience, expiration).
      const ti = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(String(tj.id_token)), { signal: AbortSignal.timeout(20_000) });
      const info = await ti.json().catch(() => ({}));
      if (!ti.ok || !info?.email) return erreur("Jeton Google invalide.", 401);
      if (String(info.aud ?? "") !== CLIENT_ID) return erreur("Jeton Google destiné à une autre application.", 401);
      if (!["https://accounts.google.com", "accounts.google.com"].includes(String(info.iss ?? ""))) return erreur("Émetteur Google invalide.", 401);
      if (Number(info.exp || 0) * 1000 < Date.now()) return erreur("Jeton Google expiré.", 401);
      if (!(info.email_verified === true || String(info.email_verified) === "true")) return erreur("E-mail Google non vérifié.", 403);
      const email = String(info.email).trim().toLowerCase();
      const scope = String(tj.scope ?? "");
      if (scope && !(scope.includes("openid") && scope.includes("email") && scope.includes("profile"))) return erreur("Scopes Google inattendus.", 400);

      // 3) Utilisateur Supabase Auth : existant ou créé (e-mail vérifié par Google).
      const admin = adminClient();
      let user = await trouverUser(admin, email);
      if (!user) {
        const { data: cree, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: info.name || "", avatar_url: info.picture || "", provider: "google" } });
        if (error || !cree?.user) {
          user = await trouverUser(admin, email);
          if (!user) { console.error("app-google-auth createUser:", error?.message); return erreur("Création du compte impossible.", 500); }
        } else user = cree.user;
      }
      const prenom = String(info.given_name || info.name || "").trim().slice(0, 80);
      if (prenom) {
        try { await admin.from("profiles").update({ prenom }).eq("id", user.id).is("prenom", null); } catch (_) {}
      }
      // 4) Session Supabase via lien magique à usage unique (le navigateur est redirigé vers /app/).
      const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: BASE + "/app/" } });
      const actionLink = (link as any)?.properties?.action_link || "";
      if (linkErr || !actionLink) {
        console.error("app-google-auth generateLink:", linkErr?.message);
        return erreur("Connexion Google vérifiée, mais création de session impossible. Réessayez ou utilisez le lien magique e-mail.", 500);
      }
      return json({ success: true, redirect_url: actionLink, email });
    }

    return erreur("Action inconnue.", 400);
  } catch (e) {
    console.error("app-google-auth:", e);
    return erreur("Erreur interne de connexion Google.", 500);
  }
});

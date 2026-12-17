// ============================================================================
//  BYOK — Bring Your Own Keys : chiffrement AES-256-GCM + tests des clés
//  BYOK_ENC_KEY (secret Edge, base64 32 octets) ne quitte jamais le serveur.
// ============================================================================
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

export const PROVIDERS: Record<string, { label: string; aide: string }> = {
  deepseek: { label: "DeepSeek (IA)", aide: "Clé API DeepSeek — utilisée par le chatbot et la prospection." },
  gemini: { label: "Google Gemini (IA)", aide: "Clé API Gemini — utilisée en secours du chatbot." },
  openrouter: { label: "OpenRouter (IA)", aide: "Clé OpenRouter — pour utiliser d'autres modèles." },
  resend: { label: "Resend (e-mails)", aide: "Clé API Resend — envoi des e-mails de prospection et notifications." },
  places: { label: "Google Places (API key)", aide: "Clé API Places (New) — recherche de prospects B2B." },
  google_service_account: { label: "Google compte de service (JSON)", aide: "JSON du compte de service Google — Drive/Agenda/Places, partagé par le client." },
};

function bytesCle(): Uint8Array {
  const b64 = (Deno.env.get("BYOK_ENC_KEY") ?? "").trim();
  if (!b64) throw new Error("BYOK_ENC_KEY non configurée.");
  const raw = atob(b64);
  if (raw.length !== 32) throw new Error("BYOK_ENC_KEY invalide (32 octets attendus).");
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function b64e(u: Uint8Array): string {
  let s = ""; for (const b of u) s += String.fromCharCode(b); return btoa(s);
}
function b64d(s: string): Uint8Array {
  const raw = atob(s); return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function chiffrer(texte: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", bytesCle(), { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(texte)));
  return `v1.${b64e(iv)}.${b64e(ct)}`;
}

export async function dechiffrer(valeur: string): Promise<string> {
  const [v, ivB64, ctB64] = String(valeur || "").split(".");
  if (v !== "v1" || !ivB64 || !ctB64) throw new Error("Format chiffré invalide.");
  const key = await crypto.subtle.importKey("raw", bytesCle(), { name: "AES-GCM" }, false, ["decrypt"]);
  const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(ivB64) }, key, b64d(ctB64));
  return new TextDecoder().decode(clair);
}

export function indiceCle(provider: string, valeur: string): string {
  const v = String(valeur || "").trim();
  if (provider === "google_service_account") {
    try { return String(JSON.parse(v).client_email || "compte de service").slice(0, 80); } catch { return "JSON compte de service"; }
  }
  return v.length >= 8 ? "…" + v.slice(-4) : "••••";
}

async function fetchJson(url: string, init: RequestInit, timeoutMs = 15000): Promise<{ ok: boolean; status: number; data: any; text: string }> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    let data: any = null; try { data = text ? JSON.parse(text) : null; } catch (_) {}
    return { ok: r.ok, status: r.status, data, text };
  } catch (e) {
    return { ok: false, status: 0, data: null, text: String(e instanceof Error ? e.message : e) };
  }
}

/** Teste une clé chez le fournisseur. Ne renvoie jamais la clé. */
export async function testerCle(provider: string, valeur: string): Promise<{ ok: boolean; message: string }> {
  const v = String(valeur || "").trim();
  if (!v) return { ok: false, message: "Clé vide." };
  if (v.length > 20000) return { ok: false, message: "Clé trop longue." };
  try {
    if (provider === "deepseek") {
      const r = await fetchJson("https://api.deepseek.com/models", { headers: { Authorization: "Bearer " + v } });
      return r.ok ? { ok: true, message: "Clé DeepSeek valide." } : { ok: false, message: `DeepSeek ${r.status}: ${(r.text || "").slice(0, 120)}` };
    }
    if (provider === "gemini") {
      const r = await fetchJson("https://generativelanguage.googleapis.com/v1beta/models?key=" + encodeURIComponent(v));
      return r.ok ? { ok: true, message: "Clé Gemini valide." } : { ok: false, message: `Gemini ${r.status}: ${(r.text || "").slice(0, 120)}` };
    }
    if (provider === "openrouter") {
      const r = await fetchJson("https://openrouter.ai/api/v1/key", { headers: { Authorization: "Bearer " + v } });
      return r.ok ? { ok: true, message: "Clé OpenRouter valide." } : { ok: false, message: `OpenRouter ${r.status}: ${(r.text || "").slice(0, 120)}` };
    }
    if (provider === "resend") {
      const r = await fetchJson("https://api.resend.com/domains", { headers: { Authorization: "Bearer " + v } });
      return r.ok ? { ok: true, message: "Clé Resend valide." } : { ok: false, message: `Resend ${r.status}: ${(r.text || "").slice(0, 120)}` };
    }
    if (provider === "places") {
      const r = await fetchJson("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": v, "X-Goog-FieldMask": "places.displayName" },
        body: JSON.stringify({ textQuery: "salon de coiffure Rabat", languageCode: "fr", maxResultCount: 1 }),
      });
      return r.ok ? { ok: true, message: "Clé Places valide." } : { ok: false, message: `Places ${r.status}: ${(r.text || "").slice(0, 140)}` };
    }
    if (provider === "google_service_account") {
      let sa: Record<string, string>;
      try { sa = JSON.parse(v); } catch { return { ok: false, message: "JSON invalide." }; }
      if (!sa.client_email || !sa.private_key) return { ok: false, message: "Champs client_email / private_key manquants." };
      const key = await importPKCS8(sa.private_key, "RS256");
      const now = Math.floor(Date.now() / 1000);
      const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/cloud-platform" })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" }).setIssuer(sa.client_email)
        .setAudience(sa.token_uri || "https://oauth2.googleapis.com/token").setIssuedAt(now).setExpirationTime(now + 600).sign(key);
      const r = await fetchJson(sa.token_uri || "https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      });
      return r.ok && r.data?.access_token ? { ok: true, message: "Compte de service Google valide." } : { ok: false, message: `Google ${r.status}: ${(r.text || "").slice(0, 140)}` };
    }
    return { ok: false, message: "Fournisseur inconnu." };
  } catch (e) {
    return { ok: false, message: String(e instanceof Error ? e.message : e).slice(0, 180) };
  }
}

/** Lit et déchiffre les clés d'un client (service_role uniquement). */
export async function lireClesClient(admin: any, tenantId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const { data } = await admin.from("client_api_keys").select("provider,encrypted_key,statut").eq("client_id", tenantId);
    for (const row of (data || [])) {
      if (row.statut !== "valide") continue;
      try { out[row.provider] = await dechiffrer(row.encrypted_key); } catch (e) { console.error("byok decrypt", row.provider, e); }
    }
  } catch (e) { console.error("byok lireClesClient:", e); }
  return out;
}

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


// ---------------------------------------------------------------------------
//  BYOK universel — endpoints IA personnalisés (OpenAI-compatible / Anthropic)
// ---------------------------------------------------------------------------
export interface EndpointIA {
  id?: string;
  nom: string;
  format: "openai" | "anthropic";
  base_url: string;
  modele: string;
  cle: string;
  est_defaut?: boolean;
}

/** Valide une URL d'endpoint : HTTPS public uniquement (anti-SSRF). */
export function normaliserBaseUrl(brut: string): string | null {
  try {
    let u = String(brut || "").trim();
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    const parsed = new URL(u);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal") || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^\[?::1\]?$/.test(host)) return null;
    if (parsed.pathname.length > 200) return null;
    return parsed.toString().replace(/\/+$/, "");
  } catch { return null; }
}

function urlChat(ep: EndpointIA): string {
  const base = normaliserBaseUrl(ep.base_url) || "";
  if (ep.format === "anthropic") {
    if (/\/messages$/.test(base)) return base;
    if (/\/v1$/.test(base)) return base + "/messages";
    return base + "/v1/messages";
  }
  if (/\/chat\/completions$/.test(base)) return base;
  return base + "/chat/completions";
}

function lireTexteReponse(ep: EndpointIA, data: any): string {
  if (ep.format === "anthropic") {
    const parts = data?.content || [];
    return Array.isArray(parts) ? parts.map((p: any) => p?.text || "").join("") : "";
  }
  return String(data?.choices?.[0]?.message?.content || "");
}

/** Teste un endpoint IA personnalisé (une requête minimale). */
export async function testerEndpointIA(format: string, baseUrl: string, modele: string, cle: string): Promise<{ ok: boolean; message: string }> {
  const base = normaliserBaseUrl(baseUrl);
  if (!base) return { ok: false, message: "URL invalide : HTTPS public requis (pas de localhost/IP privée)." };
  if (format !== "openai" && format !== "anthropic") return { ok: false, message: "Format non supporté (openai ou anthropic)." };
  const modeleNet = String(modele || "").trim().slice(0, 120);
  if (modeleNet.length < 2) return { ok: false, message: "Indiquez le nom du modèle (ex. gpt-4o-mini, llama-3.1-70b, qwen…)." };
  if (!String(cle || "").trim()) return { ok: false, message: "Clé API requise." };
  const ep: EndpointIA = { nom: "test", format: format as "openai" | "anthropic", base_url: base, modele: modeleNet, cle: cle.trim() };
  try {
    const url = urlChat(ep);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    let body: Record<string, unknown>;
    if (ep.format === "anthropic") {
      headers["x-api-key"] = ep.cle;
      headers["anthropic-version"] = "2023-06-01";
      body = { model: ep.modele, max_tokens: 8, messages: [{ role: "user", content: "Réponds uniquement par: OK" }] };
    } else {
      headers["Authorization"] = "Bearer " + ep.cle;
      body = { model: ep.modele, messages: [{ role: "user", content: "Réponds uniquement par: OK" }], max_tokens: 8, temperature: 0 };
    }
    const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(35_000) });
    const txt = await r.text();
    let data: any = null; try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
    if (!r.ok) {
      const msg = data?.error?.message || data?.message || txt || "";
      return { ok: false, message: `Refusé (${r.status}) : ${String(msg).slice(0, 160)}` };
    }
    const contenu = lireTexteReponse(ep, data).trim();
    if (!contenu) return { ok: false, message: "Réponse vide du modèle — vérifiez le nom du modèle et l'URL." };
    return { ok: true, message: `Modèle « ${ep.modele} » opérationnel.` };
  } catch (e) {
    return { ok: false, message: "Endpoint injoignable : " + String(e instanceof Error ? e.message : e).slice(0, 160) };
  }
}

/** Appelle un endpoint IA personnalisé (chat simple system + user). */
export async function appelEndpointIA(ep: EndpointIA, systeme: string, texte: string, maxTokens = 800): Promise<string> {
  const base = normaliserBaseUrl(ep.base_url);
  if (!base) throw new Error("URL d'endpoint invalide.");
  const e: EndpointIA = { ...ep, base_url: base };
  const url = urlChat(e);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  let body: Record<string, unknown>;
  if (e.format === "anthropic") {
    headers["x-api-key"] = e.cle;
    headers["anthropic-version"] = "2023-06-01";
    body = { model: e.modele, max_tokens: maxTokens, system: systeme, messages: [{ role: "user", content: texte }] };
  } else {
    headers["Authorization"] = "Bearer " + e.cle;
    body = { model: e.modele, temperature: 0.6, max_tokens: maxTokens, messages: [{ role: "system", content: systeme }, { role: "user", content: texte }] };
  }
  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const txt = await r.text();
  let data: any = null; try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
  if (!r.ok) throw new Error(`Endpoint IA ${r.status} : ${String(data?.error?.message || data?.message || txt).slice(0, 200)}`);
  const contenu = lireTexteReponse(e, data).trim();
  if (!contenu) throw new Error("Réponse vide de l'endpoint IA.");
  return contenu;
}

/** Lit et déchiffre les endpoints IA valides d'un client (défaut en premier). */
export async function lireEndpointsIA(admin: any, tenantId: string): Promise<EndpointIA[]> {
  const out: EndpointIA[] = [];
  try {
    const { data } = await admin.from("client_ai_endpoints").select("id,nom,format,base_url,modele,cle_chiffree,est_defaut").eq("client_id", tenantId).eq("statut", "valide").order("est_defaut", { ascending: false }).order("created_at", { ascending: true });
    for (const row of (data || [])) {
      try {
        out.push({ id: row.id, nom: row.nom, format: row.format, base_url: row.base_url, modele: row.modele, cle: await dechiffrer(row.cle_chiffree), est_defaut: !!row.est_defaut });
      } catch (e) { console.error("byok endpoint decrypt:", e); }
    }
  } catch (e) { console.error("byok lireEndpointsIA:", e); }
  return out;
}

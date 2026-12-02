// ============================================================================
//  seo-submit — soumet le sitemap du site à Google Search Console.
//  Réservé aux administrateurs.
//
//  Secrets attendus (au moins l'un) :
//    GSC_SERVICE_ACCOUNT_JSON
//    GOOGLE_SERVICE_ACCOUNT_JSON   (repli)
//  Le compte de service doit être ajouté comme utilisateur « Complet » de la
//  propriété Search Console (voir docs/GOOGLE_SEARCH_CONSOLE_API.md).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { SITE_URL } from "../_shared/config.ts";
import { estAdmin } from "../_shared/supabase.ts";

interface CompteService {
  client_email?: string;
  private_key?: string;
}

function base64url(donnees: Uint8Array | string): string {
  const octets = typeof donnees === "string"
    ? new TextEncoder().encode(donnees)
    : donnees;
  let binaire = "";
  for (const octet of octets) binaire += String.fromCharCode(octet);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemVersDer(pem: string): Uint8Array {
  const corps = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(corps), (c) => c.charCodeAt(0));
}

async function jetonGoogle(compte: CompteService): Promise<string> {
  if (!compte.client_email || !compte.private_key) {
    throw new Error("Compte de service Google incomplet.");
  }

  const maintenant = Math.floor(Date.now() / 1000);
  const entete = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const charges = base64url(JSON.stringify({
    iss: compte.client_email,
    scope: "https://www.googleapis.com/auth/webmasters",
    aud: "https://oauth2.googleapis.com/token",
    iat: maintenant,
    exp: maintenant + 3600,
  }));
  const aSigner = `${entete}.${charges}`;

  const cle = await crypto.subtle.importKey(
    "pkcs8",
    pemVersDer(compte.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cle,
    new TextEncoder().encode(aSigner),
  );
  const assertion = `${aSigner}.${base64url(new Uint8Array(signature))}`;

  const reponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const donnees = await reponse.json().catch(() => ({}));
  if (!reponse.ok || !donnees.access_token) {
    throw new Error(
      donnees.error_description ?? donnees.error ?? `Google a refusé (HTTP ${reponse.status}).`,
    );
  }
  return String(donnees.access_token);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
  if (!(await estAdmin(req))) return erreur("Accès réservé à l'administrateur.", 403);

  try {
    const brut = Deno.env.get("GSC_SERVICE_ACCOUNT_JSON") ??
      Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? "";
    if (!brut.trim()) {
      return erreur(
        "Aucun compte de service Google Search Console configuré " +
          "(secret GSC_SERVICE_ACCOUNT_JSON).",
        503,
      );
    }

    let compte: CompteService;
    try {
      compte = JSON.parse(brut) as CompteService;
    } catch {
      return erreur("Le JSON du compte de service Google est invalide.", 500);
    }

    const site = SITE_URL.replace(/\/+$/, "");
    const sitemap = `${site}/sitemap.xml`;
    const jeton = await jetonGoogle(compte);

    const corps = await req.json().catch(() => ({} as Record<string, unknown>));
    if (corps.action === "inspect") {
      const urls = Array.isArray(corps.urls)
        ? corps.urls.filter((u): u is string => typeof u === "string").slice(0, 20)
        : [];
      if (!urls.length) return erreur("Aucune URL à inspecter.", 400);

      const resultats = [];
      for (const inspectionUrl of urls) {
        try {
          const reponse = await fetch(
            "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${jeton}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ inspectionUrl, siteUrl: `${site}/` }),
              signal: AbortSignal.timeout(30_000),
            },
          );
          const donnees = await reponse.json().catch(() => ({}));
          if (!reponse.ok) {
            resultats.push({
              url: inspectionUrl,
              ok: false,
              status: reponse.status,
              error: (donnees as Record<string, unknown>).error ?? donnees,
            });
            continue;
          }
          const r = (donnees as Record<string, unknown>).inspectionResult as
            | Record<string, unknown>
            | undefined;
          const idx = r?.indexStatusResult as Record<string, unknown> | undefined;
          resultats.push({
            url: inspectionUrl,
            ok: true,
            verdict: idx?.verdict ?? null,
            coverageState: idx?.coverageState ?? null,
            indexingState: idx?.indexingState ?? null,
            robotsTxtState: idx?.robotsTxtState ?? null,
            lastCrawlTime: idx?.lastCrawlTime ?? null,
            googleCanonical: idx?.googleCanonical ?? null,
            userCanonical: idx?.userCanonical ?? null,
          });
        } catch (e) {
          resultats.push({ url: inspectionUrl, ok: false, error: String(e) });
        }
      }
      return json({ success: true, site, inspected_at: new Date().toISOString(), results: resultats });
    }

    const url = "https://www.googleapis.com/webmasters/v3/sites/" +
      `${encodeURIComponent(site + "/")}/sitemaps/${encodeURIComponent(sitemap)}`;
    const reponse = await fetch(url, {
      method: "PUT",
      headers: { Authorization: `Bearer ${jeton}` },
      signal: AbortSignal.timeout(20_000),
    });

    if (!reponse.ok) {
      const texte = await reponse.text().catch(() => "");
      console.error("seo-submit : Google a refusé", reponse.status, texte.slice(0, 400));
      return erreur(
        `Google Search Console a refusé la soumission (HTTP ${reponse.status}). ` +
          "Vérifiez que le compte de service est autorisé sur la propriété.",
        502,
      );
    }

    return json({
      success: true,
      sitemap,
      submitted_at: new Date().toISOString(),
    });
  } catch (erreurInterne) {
    console.error("seo-submit :", erreurInterne);
    return erreur(
      erreurInterne instanceof Error ? erreurInterne.message : "Soumission impossible.",
      500,
    );
  }
});

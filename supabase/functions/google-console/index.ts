// google-console — diagnostic + automatisation Google (Search Console / Site Verification / Workspace)
// Protégée par x-cron-key (RESEARCH_API_KEY ou CRON_SECRET). Aucun secret renvoyé.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

const SITE = "https://e-booklive.offboard-hub.com/";
const SITEMAP = "https://e-booklive.offboard-hub.com/sitemap.xml";

async function saToken(scope: string): Promise<{ token?: string; error?: string; email?: string; project?: string }> {
  try {
    const raw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? "";
    if (!raw) return { error: "GOOGLE_SERVICE_ACCOUNT_JSON absent" };
    let sa: Record<string, string>;
    try { sa = JSON.parse(raw); } catch { return { error: "GOOGLE_SERVICE_ACCOUNT_JSON n'est pas un JSON" }; }
    if (!sa.client_email || !sa.private_key) return { error: "JSON service account incomplet" };
    const key = await importPKCS8(sa.private_key, "RS256");
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(sa.client_email)
      .setAudience(sa.token_uri || "https://oauth2.googleapis.com/token")
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);
    const r = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return { error: `token SA ${r.status}: ${j.error_description || j.error || ""}`.slice(0, 220), email: sa.client_email, project: sa.project_id };
    return { token: j.access_token, email: sa.client_email, project: sa.project_id };
  } catch (e) { return { error: String(e instanceof Error ? e.message : e).slice(0, 220) }; }
}

async function userToken(): Promise<{ token?: string; error?: string; source?: string }> {
  try {
    const rt = Deno.env.get("GOOGLE_REFRESH_TOKEN") ?? "";
    const cid = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
    const cs = Deno.env.get("GOOGLE_CIENT_SECRET") ?? Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
    if (!rt || !cid || !cs) return { error: "GOOGLE_REFRESH_TOKEN/CLIENT_ID/CLIENT_SECRET absents" };
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cid, client_secret: cs, refresh_token: rt, grant_type: "refresh_token" }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return { error: `refresh user ${r.status}: ${j.error_description || j.error || ""}`.slice(0, 200) };
    return { token: j.access_token, source: "GOOGLE_REFRESH_TOKEN" };
  } catch (e) { return { error: String(e instanceof Error ? e.message : e).slice(0, 200) }; }
}

async function api(method: string, url: string, token: string, body?: unknown) {
  const r = await fetch(url, {
    method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await r.text();
  let data: unknown = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = { raw: txt.slice(0, 200) }; }
  return { ok: r.ok, status: r.status, data };
}

function errMessage(d: unknown): string {
  try {
    const o = d as Record<string, unknown>;
    const e = (o?.error ?? {}) as Record<string, unknown>;
    return String(e.message ?? e.status ?? JSON.stringify(o).slice(0, 200));
  } catch { return "erreur"; }
}

async function diagnose() {
  const out: Record<string, unknown> = { site: SITE, sitemap: SITEMAP };
  const saWeb = await saToken("https://www.googleapis.com/auth/webmasters");
  const saSv = await saToken("https://www.googleapis.com/auth/siteverification");
  out.service_account = { email: saWeb.email || saSv.email || null, project: saWeb.project || saSv.project || null, webmasters_token: !!saWeb.token, siteverification_token: !!saSv.token, error_webmasters: saWeb.error || null, error_siteverification: saSv.error || null };
  if (saWeb.token) {
    const s = await api("GET", "https://www.googleapis.com/webmasters/v3/sites", saWeb.token);
    out.sa_sites = s.ok ? ((s.data as { siteEntry?: unknown[] })?.siteEntry ?? []) : { status: s.status, error: errMessage(s.data) };
  }
  if (saSv.token) {
    const t = await api("POST", "https://www.googleapis.com/siteVerification/v1/token", saSv.token, { site: { type: "SITE", identifier: SITE }, verificationMethod: "META" });
    out.sa_verify_token = t.ok ? t.data : { status: t.status, error: errMessage(t.data) };
  }
  const u = await userToken();
  out.user = { token: !!u.token, error: u.error || null };
  if (u.token) {
    const checks: Record<string, unknown> = {};
    const run = async (name: string, url: string) => {
      const r = await api("GET", url, u.token!);
      checks[name] = r.ok ? { ok: true, data: r.data } : { ok: false, status: r.status, error: errMessage(r.data) };
    };
    await Promise.all([
      run("gmail", "https://gmail.googleapis.com/gmail/v1/users/me/profile"),
      run("calendar", "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1"),
      run("drive", "https://www.googleapis.com/drive/v3/about?fields=user"),
      run("search_console_sites", "https://www.googleapis.com/webmasters/v3/sites"),
    ]);
    out.user_checks = checks;
    const tok = await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + u.token).then((r) => r.json()).catch(() => ({}));
    out.user_scope = tok.scope || null;
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const key = req.headers.get("x-cron-key") ?? "";
  const allowed = [Deno.env.get("RESEARCH_API_KEY") ?? "", Deno.env.get("CRON_SECRET") ?? ""].filter(Boolean);
  if (!key || !allowed.includes(key)) return erreur("Non autorisé.", 401);
  try {
    const url = new URL(req.url);
    const action = (url.searchParams.get("action") || "diagnose").toLowerCase();
    if (action === "diagnose") return json(await diagnose());
    if (action === "verify-token") {
      const sa = await saToken("https://www.googleapis.com/auth/siteverification");
      if (!sa.token) return erreur(sa.error || "SA token indisponible", 400);
      const t = await api("POST", "https://www.googleapis.com/siteVerification/v1/token", sa.token, { site: { type: "SITE", identifier: SITE }, verificationMethod: "META" });
      if (!t.ok) return erreur("Token de vérification : " + errMessage(t.data), 400);
      return json({ ok: true, token: (t.data as Record<string, unknown>)?.token ?? null, method: "META", site: SITE });
    }
    if (action === "verify") {
      const saS = await saToken("https://www.googleapis.com/auth/siteverification");
      if (!saS.token) return erreur(saS.error || "SA token indisponible", 400);
      const v = await api("POST", "https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=META", saS.token, { site: { type: "SITE", identifier: SITE } });
      const saW = await saToken("https://www.googleapis.com/auth/webmasters");
      let added: unknown = null, submitted: unknown = null, listed: unknown = null;
      if (saW.token) {
        added = await api("PUT", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE), saW.token);
        listed = await api("GET", "https://www.googleapis.com/webmasters/v3/sites", saW.token);
        submitted = await api("PUT", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/sitemaps/" + encodeURIComponent(SITEMAP), saW.token);
      }
      return json({
        ok: v.ok, verify_status: v.status, verify_error: v.ok ? null : errMessage(v.data),
        add_site: added ? { ok: (added as { ok: boolean }).ok, status: (added as { status: number }).status, error: (added as { ok: boolean }).ok ? null : errMessage((added as { data: unknown }).data) } : null,
        sites: listed ? (listed as { data: unknown }).data : null,
        submit_sitemap: submitted ? { ok: (submitted as { ok: boolean }).ok, status: (submitted as { status: number }).status, error: (submitted as { ok: boolean }).ok ? null : errMessage((submitted as { data: unknown }).data) } : null,
        sitemap: SITEMAP,
      });
    }
    if (action === "clean") {
      const sa = await saToken("https://www.googleapis.com/auth/webmasters");
      if (!sa.token) return erreur(sa.error || "SA token indisponible", 400);
      const bad = "https://e-booklive.offboard-hub.com/google/search-console";
      const del = await api("DELETE", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/sitemaps/" + encodeURIComponent(bad), sa.token);
      const listed = await api("GET", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/sitemaps", sa.token);
      return json({ ok: del.ok, status: del.status, error: del.ok ? null : errMessage(del.data), sitemaps: listed.data });
    }
    if (action === "sitemaps") {
      const sa = await saToken("https://www.googleapis.com/auth/webmasters");
      if (!sa.token) return erreur(sa.error || "SA token indisponible", 400);
      const r = await api("GET", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/sitemaps", sa.token);
      return json({ ok: r.ok, status: r.status, data: r.data, sitemap: SITEMAP });
    }
    if (action === "places-test") {
      const sa = await saToken("https://www.googleapis.com/auth/cloud-platform");
      if (!sa.token) return json({ ok: false, error: sa.error });
      const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { Authorization: "Bearer " + sa.token, "Content-Type": "application/json", "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating" },
        body: JSON.stringify({ textQuery: "salon de coiffure Rabat Maroc", languageCode: "fr", maxResultCount: 3 }),
      });
      const d = await r.json().catch(() => ({}));
      return json({ ok: r.ok, status: r.status, count: (d.places || []).length, places: (d.places || []).slice(0, 3), error: r.ok ? null : (d.error && (d.error.message || d.error.status)) });
    }
    if (action === "submit") {
      const saW = await saToken("https://www.googleapis.com/auth/webmasters");
      if (!saW.token) return erreur(saW.error || "SA token indisponible", 400);
      const listed = await api("GET", "https://www.googleapis.com/webmasters/v3/sites", saW.token);
      const added = await api("PUT", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE), saW.token);
      const submitted = await api("PUT", "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/sitemaps/" + encodeURIComponent(SITEMAP), saW.token);
      return json({ ok: submitted.ok, listed: listed.data, add_site: { ok: added.ok, status: added.status, error: added.ok ? null : errMessage(added.data) }, submit_sitemap: { ok: submitted.ok, status: submitted.status, error: submitted.ok ? null : errMessage(submitted.data) }, sitemap: SITEMAP });
    }
    return erreur("Action inconnue (diagnose|verify-token|verify|submit).", 400);
  } catch (e) {
    console.error("google-console:", e);
    return erreur("Erreur interne Google Console.", 500);
  }
});

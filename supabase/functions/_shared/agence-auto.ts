// ============================================================================
//  agence-auto — utilitaires d'automatisation Studio Agence
//  (scraping site client, base de connaissances, liens Telegram/espace)
// ============================================================================

export function normaliserUrl(brut: string): string | null {
  try {
    let u = String(brut || "").trim();
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    const parsed = new URL(u);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host.endsWith(".local") || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
    return parsed.toString();
  } catch { return null; }
}

export function texteDeHtml(html: string): string {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export async function lireSite(urlBrute: string): Promise<{ ok: boolean; url?: string; titre?: string; texte?: string; error?: string }> {
  const url = normaliserUrl(urlBrute);
  if (!url) return { ok: false, error: "URL invalide" };
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StudioAgenceBot/1.0; +https://e-booklive.offboard-hub.com/studio-agence)", "Accept": "text/html,text/plain;q=0.8,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) return { ok: false, url, error: `HTTP ${r.status}` };
    const type = (r.headers.get("content-type") || "").toLowerCase();
    if (!/text\/html|text\/plain|application\/xhtml/.test(type)) return { ok: false, url, error: "contenu non texte" };
    const brut = (await r.text()).slice(0, 600_000);
    const titre = (brut.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 140);
    const mailsPage = extraireEmails(brut);
    const texte = (texteDeHtml(brut) + (mailsPage.length ? "\n\nEmails de contact : " + mailsPage.join(", ") : "")).slice(0, 9000);
    if (texte.length < 80) return { ok: false, url, error: "page trop pauvre" };
    return { ok: true, url, titre, texte };
  } catch (e) {
    return { ok: false, url, error: String(e instanceof Error ? e.message : e).slice(0, 160) };
  }
}

export interface FicheTenant {
  entreprise: string; secteur?: string; ville?: string; pays?: string; site_web?: string;
  besoin?: string; email?: string; telephone?: string; agents?: string[]; plan?: string;
}

/** Crée les premières connaissances du tenant (fiche + site web). */
export async function amorcerConnaissances(admin: any, tenantId: string, fiche: FicheTenant): Promise<{ ajoutes: number; site: string }> {
  let ajoutes = 0;
  const lignes = [
    `Entreprise : ${fiche.entreprise}`,
    fiche.secteur ? `Secteur / activité : ${fiche.secteur}` : "",
    fiche.ville ? `Ville : ${fiche.ville}` : "",
    fiche.pays ? `Pays : ${fiche.pays}` : "",
    fiche.site_web ? `Site web : ${fiche.site_web}` : "",
    fiche.telephone ? `Téléphone / WhatsApp : ${fiche.telephone}` : "",
    fiche.email ? `E-mail de contact : ${fiche.email}` : "",
    fiche.besoin ? `Besoin exprimé par le client : ${fiche.besoin}` : "",
    fiche.agents && fiche.agents.length ? `Agents actifs : ${fiche.agents.join(", ")}` : "",
    fiche.plan ? `Pack : ${fiche.plan}` : "",
  ].filter(Boolean);
  const { error: e1 } = await admin.from("agence_knowledge").insert({
    tenant_id: tenantId,
    titre: `Fiche entreprise — ${fiche.entreprise}`,
    contenu: lignes.join("\n"),
    source: "onboarding",
    tags: ["onboarding", "entreprise"],
  });
  if (!e1) ajoutes += 1;
  else console.error("amorcerConnaissances fiche:", e1.message);

  let site = "";
  if (fiche.site_web) {
    const lu = await lireSite(fiche.site_web);
    if (lu.ok && lu.texte) {
      const contenu = `${lu.titre ? lu.titre + "\n\n" : ""}${lu.texte}`.slice(0, 9000);
      const { error: e2 } = await admin.from("agence_knowledge").insert({
        tenant_id: tenantId,
        titre: `Site web — ${(lu.titre || fiche.site_web).slice(0, 120)}`,
        contenu,
        source: "site_web",
        tags: ["site", "scraping"],
      });
      if (!e2) ajoutes += 1;
      site = lu.url || fiche.site_web;
    }
  }
  return { ajoutes, site };
}

/** Extrait les e-mails d'un texte (pour la prospection). */
export function extraireEmails(texte: string): string[] {
  const interdits = /(example\.|sentry|wixpress|googleapis|gstatic|facebook|instagram|linkedin|twitter|tiktok|youtube|cloudflare|schema\.org|\.png|\.jpg|\.webp|\.svg|\.gif|\.css|\.js)/i;
  const trouves = String(texte || "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
  return Array.from(new Set(trouves)).filter((e) => !interdits.test(e) && e.length < 90).slice(0, 5);
}

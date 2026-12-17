// app-source-upload — upload de fichiers sources (PDF, DOCX, TXT/MD/CSV) dans Mon espace.
// JWT membre owner/admin, extraction du texte, chunking, collection + connaissances + stockage privé.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";
import { extractText, getDocumentProxy } from "npm:unpdf@0.12.1";
import JSZip from "npm:jszip@3.10.1";
import { consommerQuota } from "../_shared/rate-limit.ts";

const MAX_KNOWLEDGE = 60;
const MAX_FILE = 12 * 1024 * 1024;
const CHUNK = 7500;

function esc(v: unknown): string { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); }
function nettoyerXml(s: string): string {
  return s.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<w:br\/>/g, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function decouper(texte: string): string[] {
  const t = texte.replace(/\r\n/g, "\n").trim();
  if (t.length <= CHUNK) return t ? [t] : [];
  const out: string[] = []; let i = 0;
  while (i < t.length) {
    let fin = Math.min(i + CHUNK, t.length);
    if (fin < t.length) { const coupe = t.lastIndexOf("\n", fin); if (coupe > i + 3000) fin = coupe; }
    const morceau = t.slice(i, fin).trim(); if (morceau.length >= 20) out.push(morceau);
    i = fin;
  }
  return out;
}

async function contexte(req: Request): Promise<{ user: any; admin: any; member: any; tenant: any; clientId: string; role: string } | { error: string; status: number }> {
  const user = await utilisateurCourant(req);
  if (!user) return { error: "Connexion requise.", status: 401 };
  const admin = adminClient();
  if (user.email) {
    const { data: invs } = await admin.from("members").select("id").ilike("invited_email", user.email).eq("statut", "invite");
    for (const inv of (invs || [])) await admin.from("members").update({ user_id: user.id, statut: "actif" }).eq("id", (inv as any).id);
  }
  const { data: memberships } = await admin.from("members").select("id,client_id,user_id,role,statut").eq("user_id", user.id).eq("statut", "actif").order("created_at", { ascending: true });
  let member: any = null;
  const demande = String(req.headers.get("x-client-id") || "").trim();
  if (demande) {
    member = (memberships || []).find((m: any) => String(m.client_id) === demande) || null;
    if (!member) return { error: "Espace client introuvable ou accès non autorisé.", status: 404 };
  } else if ((memberships || []).length) member = memberships![0];
  if (!member && user.email) {
    const { data: tenantExist } = await admin.from("agence_tenants").select("id").ilike("email", user.email).order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (tenantExist) {
      const { count } = await admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", tenantExist.id);
      if (!count) { const { data: cree } = await admin.from("members").insert({ client_id: tenantExist.id, user_id: user.id, role: "owner", statut: "actif", invited_email: user.email }).select("id,client_id,user_id,role,statut").single(); member = cree; }
    }
  }
  if (!member) return { error: "Aucun espace client associé à cet e-mail.", status: 404 };
  const { data: tenant } = await admin.from("agence_tenants").select("id,nom_entreprise").eq("id", member.client_id).maybeSingle();
  if (!tenant) return { error: "Espace client introuvable.", status: 404 };
  return { user, admin, member, tenant, clientId: String(member.client_id), role: String(member.role) };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const ctx = await contexte(req);
    if ("error" in ctx) return erreur(ctx.error, ctx.status);
    const { user, admin, tenant, clientId, role } = ctx;
    if (!(role === "owner" || role === "admin")) return erreur("Réservé au propriétaire ou administrateur.", 403);
    if (!(await consommerQuota(admin, `upload:${user.id}`, 30, 3600))) return erreur("Trop d’imports de fichiers. Réessayez plus tard.", 429);
    if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);
    let form: FormData;
    try { form = await req.formData(); } catch (_) { return erreur("Envoi de fichier invalide.", 400); }
    const file = form.get("file");
    if (!(file instanceof File)) return erreur("Aucun fichier reçu.", 400);
    if (file.size <= 0) return erreur("Fichier vide.", 400);
    if (file.size > MAX_FILE) return erreur("Fichier trop volumineux (12 Mo maximum).", 400);
    const nomFichier = String(file.name || "document").slice(0, 160);
    const ext = (nomFichier.split(".").pop() || "").toLowerCase();
    if (!["pdf", "docx", "txt", "md", "csv"].includes(ext)) return erreur("Format non supporté. Formats acceptés : PDF, DOCX, TXT, MD, CSV.", 400);
    const { count } = await admin.from("agence_knowledge").select("id", { count: "exact", head: true }).eq("tenant_id", clientId);
    if ((count || 0) >= MAX_KNOWLEDGE) return erreur(`Limite de ${MAX_KNOWLEDGE} connaissances atteinte.`, 400);

    const buf = new Uint8Array(await file.arrayBuffer());
    let texte = "";
    try {
      if (ext === "pdf") {
        const pdf = await getDocumentProxy(buf);
        const res: any = await extractText(pdf, { mergePages: true });
        texte = Array.isArray(res?.text) ? res.text.join("\n") : String(res?.text || "");
      } else if (ext === "docx") {
        const zip = await JSZip.loadAsync(buf);
        const f = zip.file("word/document.xml");
        if (!f) return erreur("Document Word illisible (document.xml absent).", 400);
        texte = nettoyerXml(await f.async("string"));
      } else {
        texte = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      }
    } catch (e) {
      console.error("app-source-upload extraction:", e);
      return erreur(ext === "pdf" ? "Extraction PDF impossible (PDF protégé ou scanné ?). Copiez le texte ou importez une page web." : "Lecture du fichier impossible.", 400);
    }
    texte = String(texte || "").replace(/\u0000/g, "").trim();
    if (texte.length < 30) return erreur("Aucun texte exploitable trouvé dans ce fichier. Pour un PDF scanné, copiez le texte ou importez la page web.", 400);
    const morceaux = decouper(texte);
    if (!morceaux.length) return erreur("Aucun texte exploitable.", 400);
    if ((count || 0) + morceaux.length > MAX_KNOWLEDGE) return erreur(`Ce fichier ajouterait ${morceaux.length} connaissances et dépasserait la limite de ${MAX_KNOWLEDGE}.`, 400);

    const titreBase = String(form.get("titre") || nomFichier.replace(/\.[^.]+$/, "") || "Document").trim().slice(0, 120) || "Document";
    const { data: coll, error: cErr } = await admin.from("knowledge_collections").insert({ client_id: clientId, nom: "Source — " + titreBase.slice(0, 100), description: "Fichier importé depuis Mon espace" }).select("id").single();
    if (cErr) { console.error("app-source-upload collection:", cErr.message); return erreur("Création de la collection impossible.", 500); }
    const chemin = `sources/${clientId}/${crypto.randomUUID()}.${ext}`;
    let storageOk = false;
    try { const up = await admin.storage.from("client-sources").upload(chemin, new Blob([buf], { type: file.type || "application/octet-stream" }), { contentType: file.type || "application/octet-stream", upsert: false }); storageOk = !up.error; if (up.error) console.error("app-source-upload storage:", up.error.message); } catch (e) { console.error("app-source-upload storage:", e); }
    const typeSource = ext === "pdf" ? "pdf" : ext === "docx" ? "docx" : "txt";
    const { data: src, error: sErr } = await admin.from("client_sources").insert({ client_id: clientId, type: typeSource, nom: titreBase, taille: file.size, statut: "indexe", collection_id: coll.id, storage_path: storageOk ? chemin : null }).select("id").single();
    if (sErr) { await admin.from("knowledge_collections").delete().eq("id", coll.id); if (storageOk) await admin.storage.from("client-sources").remove([chemin]); return erreur("Enregistrement de la source impossible.", 500); }
    const lignes = morceaux.map((m, i) => ({ tenant_id: clientId, collection_id: coll.id, titre: morceaux.length > 1 ? `${titreBase} (${i + 1}/${morceaux.length})` : titreBase, contenu: m, source: "fichier", tags: ["mon-espace", "fichier"] }));
    const { error: kErr } = await admin.from("agence_knowledge").insert(lignes);
    if (kErr) { console.error("app-source-upload knowledge:", kErr.message); await admin.from("client_sources").delete().eq("id", src.id); await admin.from("knowledge_collections").delete().eq("id", coll.id); if (storageOk) await admin.storage.from("client-sources").remove([chemin]); return erreur("Indexation impossible.", 500); }
    await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "source_add_file", cible: coll.id, details: { nom: titreBase, type: ext, taille: file.size, connaissances: morceaux.length, stockage: storageOk } });
    return json({ success: true, id: src.id, nom: titreBase, connaissances: morceaux.length, message: `Fichier importé : ${morceaux.length} connaissance(s) ajoutée(s). Vos agents peuvent l’utiliser.` });
  } catch (e) {
    console.error("app-source-upload:", e);
    return erreur("Erreur interne lors de l’import du fichier.", 500);
  }
});

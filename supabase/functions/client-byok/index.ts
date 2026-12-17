// client-byok — gestion BYOK sécurisée (JWT membre owner/admin ; clés jamais renvoyées).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";
import { PROVIDERS, chiffrer, dechiffrer, indiceCle, testerCle, normaliserBaseUrl, testerEndpointIA } from "../_shared/byok.ts";

async function contexte(req: Request) {
  const user = await utilisateurCourant(req);
  if (!user) return { error: "Connexion requise.", status: 401 } as const;
  const admin = adminClient();
  if (user.email) {
    const { data: invs } = await admin.from("members").select("id").ilike("invited_email", user.email).eq("statut", "invite");
    for (const inv of (invs || [])) await admin.from("members").update({ user_id: user.id, statut: "actif" }).eq("id", (inv as any).id);
  }
  const { data: memberships } = await admin.from("members").select("client_id,role,statut").eq("user_id", user.id).eq("statut", "actif").order("created_at", { ascending: true });
  let member: any = null;
  const demande = String(req.headers.get("x-client-id") || "").trim();
  if (demande) {
    member = (memberships || []).find((m: any) => String(m.client_id) === demande) || null;
    if (!member) return { error: "Espace client introuvable ou accès non autorisé.", status: 404 } as const;
  } else if ((memberships || []).length) member = memberships![0];
  if (!member && user.email) {
    const email = (user.email || "").toLowerCase();
    const { data: tenant } = await admin.from("agence_tenants").select("id").ilike("email", email).limit(1).maybeSingle();
    if (tenant) {
      const { count } = await admin.from("members").select("id", { count: "exact", head: true }).eq("client_id", tenant.id);
      if (!count) {
        await admin.from("members").insert({ client_id: tenant.id, user_id: user.id, role: "owner", statut: "actif", invited_email: email });
        member = { client_id: tenant.id, role: "owner", statut: "actif" };
      }
    }
  }
  if (!member) return { error: "Aucun espace client associé à cet e-mail. Utilisez l'e-mail de votre espace Studio Agence.", status: 404 } as const;
  if (!["owner", "admin"].includes(String(member.role))) return { error: "Réservé au propriétaire ou administrateur du compte.", status: 403 } as const;
  return { user, admin, clientId: String(member.client_id), role: String(member.role) } as const;
}

async function endpoints(admin: any, clientId: string) {
  const { data } = await admin.from("client_ai_endpoints").select("id,nom,format,base_url,modele,cle_indice,statut,last_error,last_tested_at,est_defaut,updated_at").eq("client_id", clientId).order("est_defaut", { ascending: false }).order("created_at", { ascending: true });
  return data || [];
}

async function liste(admin: any, clientId: string) {
  const { data } = await admin.from("client_api_keys").select("provider,label,key_hint,statut,last_error,last_tested_at,updated_at").eq("client_id", clientId);
  const byP = new Map((data || []).map((r: any) => [r.provider, r]));
  return (Object.keys(PROVIDERS)).map((p) => ({
    provider: p,
    label: PROVIDERS[p].label,
    aide: PROVIDERS[p].aide,
    configure: byP.has(p),
    key_hint: byP.get(p)?.key_hint || null,
    statut: byP.get(p)?.statut || "absent",
    last_error: byP.get(p)?.last_error || null,
    last_tested_at: byP.get(p)?.last_tested_at || null,
  }));
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const ctx = await contexte(req);
  if ("error" in ctx) return erreur(ctx.error, ctx.status);
  const { user, admin, clientId } = ctx;
  try {
    const url = new URL(req.url);
    const b = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
    const action = String(b.action ?? url.searchParams.get("action") ?? "list").toLowerCase();
    if (action === "list") {
      return json({ success: true, client_id: clientId, byok_enabled: true, providers: await liste(admin, clientId), ai_endpoints: await endpoints(admin, clientId), note: "Vos clés sont chiffrées (AES-256-GCM) et ne sont jamais renvoyées au navigateur ni affichées dans les journaux." });
    }
    if (action === "save") {
      const provider = String(b.provider ?? "").trim();
      if (!PROVIDERS[provider]) return erreur("Fournisseur inconnu.", 400);
      const valeur = String(b.value ?? "").trim();
      if (!valeur) return erreur("Collez votre clé ou votre JSON.", 400);
      if (valeur.length > 20000) return erreur("Clé trop longue.", 400);
      const test = await testerCle(provider, valeur);
      if (!test.ok) return erreur("Clé refusée par le fournisseur : " + test.message, 400);
      const encrypted = await chiffrer(valeur);
      const hint = indiceCle(provider, valeur);
      const label = String(b.label ?? PROVIDERS[provider].label).trim().slice(0, 120);
      const row = {
        client_id: clientId, provider, label, encrypted_key: encrypted, key_hint: hint,
        statut: "valide", last_error: null, last_tested_at: new Date().toISOString(),
        created_by: user.id, updated_at: new Date().toISOString(),
      };
      const { error } = await admin.from("client_api_keys").upsert(row, { onConflict: "client_id,provider" });
      if (error) { console.error("client-byok save:", error.message); return erreur("Enregistrement impossible.", 500); }
      await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_save", cible: provider, details: { statut: "valide" } });
      return json({ success: true, provider, key_hint: hint, statut: "valide", message: "Clé testée et enregistrée. Vos agents l'utiliseront automatiquement." });
    }
    if (action === "test") {
      const provider = String(b.provider ?? "").trim();
      if (!PROVIDERS[provider]) return erreur("Fournisseur inconnu.", 400);
      const { data: row } = await admin.from("client_api_keys").select("encrypted_key").eq("client_id", clientId).eq("provider", provider).maybeSingle();
      let valeur = String(b.value ?? "").trim();
      if (!valeur) {
        if (!row) return erreur("Aucune clé enregistrée pour ce fournisseur.", 404);
        valeur = await dechiffrer(row.encrypted_key);
      }
      const test = await testerCle(provider, valeur);
      await admin.from("client_api_keys").update({ statut: test.ok ? "valide" : "invalide", last_error: test.ok ? null : test.message, last_tested_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("client_id", clientId).eq("provider", provider);
      await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_test", cible: provider, details: { statut: test.ok ? "valide" : "invalide" } });
      return json({ success: true, ok: test.ok, provider, statut: test.ok ? "valide" : "invalide", message: test.message });
    }
    if (action === "save_endpoint") {
      const nom = String(b.nom ?? "").trim().slice(0, 80);
      const format = String(b.format ?? "openai").trim().toLowerCase();
      const base = normaliserBaseUrl(String(b.base_url ?? ""));
      const modele = String(b.modele ?? "").trim().slice(0, 120);
      const cle = String(b.cle ?? "").trim();
      if (nom.length < 2) return erreur("Donnez un nom à ce modèle (ex. « Mon OpenAI », « Groq Llama », « Qwen »).", 400);
      if (format !== "openai" && format !== "anthropic") return erreur("Format non supporté (openai ou anthropic).", 400);
      if (!base) return erreur("URL de base invalide : HTTPS public requis, sans localhost/IP privée.", 400);
      if (modele.length < 2) return erreur("Indiquez le nom du modèle (ex. gpt-4o-mini, llama-3.1-70b, qwen-plus…).", 400);
      if (!cle) return erreur("Collez la clé API de ce fournisseur.", 400);
      const test = await testerEndpointIA(format, base, modele, cle);
      if (!test.ok) return erreur("Test du modèle échoué : " + test.message, 400);
      const encrypted = await chiffrer(cle);
      const hint = indiceCle("custom", cle);
      const { data: all } = await admin.from("client_ai_endpoints").select("id,est_defaut").eq("client_id", clientId);
      const existing = (all || []).find((x: any) => x.nom === nom);
      const aucunDefaut = !(all || []).some((x: any) => x.est_defaut);
      const row = {
        client_id: clientId, nom, format, base_url: base, modele, cle_chiffree: encrypted, cle_indice: hint,
        statut: "valide", last_error: null, last_tested_at: new Date().toISOString(),
        est_defaut: existing ? undefined : aucunDefaut, created_by: user.id, updated_at: new Date().toISOString(),
      };
      if (existing) delete (row as any).est_defaut;
      const { error } = await admin.from("client_ai_endpoints").upsert(row, { onConflict: "client_id,nom" });
      if (error) { console.error("client-byok endpoint save:", error.message); return erreur("Enregistrement du modèle impossible.", 500); }
      await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_endpoint_save", cible: nom, details: { format, modele, statut: "valide" } });
      return json({ success: true, nom, modele, statut: "valide", message: "Modèle testé et enregistré. Vos agents l'utiliseront automatiquement (s'il est par défaut)." });
    }
    if (action === "test_endpoint" || action === "delete_endpoint" || action === "default_endpoint") {
      const id = String(b.id ?? "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Modèle introuvable.", 400);
      const { data: ep } = await admin.from("client_ai_endpoints").select("id,nom,format,base_url,modele,cle_chiffree,est_defaut").eq("client_id", clientId).eq("id", id).maybeSingle();
      if (!ep) return erreur("Modèle introuvable.", 404);
      if (action === "test_endpoint") {
        let cle = ""; try { cle = await dechiffrer(ep.cle_chiffree); } catch (_) {}
        const test = await testerEndpointIA(ep.format, ep.base_url, ep.modele, cle);
        await admin.from("client_ai_endpoints").update({ statut: test.ok ? "valide" : "invalide", last_error: test.ok ? null : test.message, last_tested_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
        await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_endpoint_test", cible: ep.nom, details: { statut: test.ok ? "valide" : "invalide" } });
        return json({ success: true, ok: test.ok, statut: test.ok ? "valide" : "invalide", message: test.message });
      }
      if (action === "delete_endpoint") {
        await admin.from("client_ai_endpoints").delete().eq("id", id).eq("client_id", clientId);
        if (ep.est_defaut) {
          const { data: rest } = await admin.from("client_ai_endpoints").select("id").eq("client_id", clientId).order("created_at", { ascending: true }).limit(1);
          if (rest && rest[0]) await admin.from("client_ai_endpoints").update({ est_defaut: true, updated_at: new Date().toISOString() }).eq("id", rest[0].id);
        }
        await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_endpoint_delete", cible: ep.nom, details: {} });
        return json({ success: true, message: "Modèle supprimé. Vos agents repassent sur les autres modèles / la plateforme." });
      }
      // default_endpoint
      await admin.from("client_ai_endpoints").update({ est_defaut: false, updated_at: new Date().toISOString() }).eq("client_id", clientId);
      await admin.from("client_ai_endpoints").update({ est_defaut: true, updated_at: new Date().toISOString() }).eq("id", id).eq("client_id", clientId);
      await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_endpoint_default", cible: ep.nom, details: {} });
      return json({ success: true, message: "Modèle défini par défaut : vos agents l'utiliseront en priorité." });
    }
    if (action === "delete") {
      const provider = String(b.provider ?? "").trim();
      if (!PROVIDERS[provider]) return erreur("Fournisseur inconnu.", 400);
      await admin.from("client_api_keys").delete().eq("client_id", clientId).eq("provider", provider);
      await admin.from("audit_log").insert({ client_id: clientId, user_id: user.id, action: "byok_delete", cible: provider, details: {} });
      return json({ success: true, provider, message: "Clé supprimée. Le compte repasse sur les clés de la plateforme." });
    }
    return erreur("Action inconnue (list|save|test|delete).", 400);
  } catch (e) {
    console.error("client-byok:", e);
    return erreur("Erreur interne BYOK.", 500);
  }
});

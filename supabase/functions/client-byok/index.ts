// client-byok — gestion BYOK sécurisée (JWT membre owner/admin ; clés jamais renvoyées).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";
import { PROVIDERS, chiffrer, dechiffrer, indiceCle, testerCle } from "../_shared/byok.ts";

async function contexte(req: Request) {
  const user = await utilisateurCourant(req);
  if (!user) return { error: "Connexion requise.", status: 401 } as const;
  const admin = adminClient();
  let { data: member } = await admin.from("members").select("client_id,role,statut").eq("user_id", user.id).eq("statut", "actif").limit(1).maybeSingle();
  if (!member) {
    // Première connexion : si l'e-mail correspond à un client sans membres, créer owner.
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
      return json({ success: true, client_id: clientId, byok_enabled: true, providers: await liste(admin, clientId), note: "Vos clés sont chiffrées (AES-256-GCM) et ne sont jamais renvoyées au navigateur ni affichées dans les journaux." });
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

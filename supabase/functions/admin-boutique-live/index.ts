// ============================================================================
//  admin-boutique-live — active/désactive le mode live de La Boutique.
//  Réservé aux administrateurs (profiles.is_admin ou ADMIN_EMAILS).
//
//  Pendant le mode live (2 à 3 heures) :
//   • le Pack Complet est remisé de 5 à 10 % ;
//   • l'administrateur peut acheter en démonstration gratuite (voir checkouts).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, estAdmin } from "../_shared/supabase.ts";

interface CorpsRequete {
  actif?: boolean;
  remise_pct?: number;
  heures?: number;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  if (!(await estAdmin(req))) {
    return erreur("Accès réservé à l'administrateur.", 403);
  }

  try {
    const corps = (await req.json().catch(() => ({}))) as CorpsRequete;
    const actif = corps.actif === true;
    const remise = Math.round(Number(corps.remise_pct ?? 5));
    const heures = Math.round(Number(corps.heures ?? 3));

    if (actif && (!Number.isFinite(remise) || remise < 5 || remise > 10)) {
      return erreur("La remise doit être comprise entre 5 et 10 %.", 400);
    }
    if (actif && heures !== 2 && heures !== 3) {
      return erreur("La durée du mode live doit être de 2 ou 3 heures.", 400);
    }

    const admin = adminClient();
    const maintenant = new Date();
    const fin = new Date(maintenant.getTime() + Math.round(heures) * 3600 * 1000);

    const { data, error } = await admin
      .from("boutique_mode_live")
      .update({
        actif,
        remise_pct: actif ? remise : 5,
        started_at: actif ? maintenant.toISOString() : null,
        ends_at: actif ? fin.toISOString() : null,
        updated_at: maintenant.toISOString(),
      })
      .eq("id", true)
      .select("actif, remise_pct, ends_at")
      .maybeSingle();

    if (error) throw new Error(error.message);

    const etat = data ?? {
      actif: false,
      remise_pct: 5,
      ends_at: null,
    };

    return json({
      success: true,
      etat: {
        actif: etat.actif === true && etat.ends_at != null &&
          new Date(String(etat.ends_at)).getTime() > Date.now(),
        remise_pct: etat.actif === true ? Number(etat.remise_pct) : 0,
        ends_at: etat.actif === true ? etat.ends_at : null,
      },
      message: actif
        ? `Mode live activé : Pack Complet −${remise} % pendant ${heures} h.`
        : "Mode live désactivé.",
    });
  } catch (erreurInterne) {
    console.error("admin-boutique-live :", erreurInterne);
    return erreur("Réglage du mode live impossible.", 500);
  }
});

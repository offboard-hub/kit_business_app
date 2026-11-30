// ============================================================================
//  MODE LIVE BOUTIQUE — lecture de l'état et calcul du prix remisé.
//  Source de vérité : table `public.boutique_mode_live` (service_role).
// ============================================================================

import { adminClient } from "./supabase.ts";

export interface EtatBoutiqueLive {
  actif: boolean;
  remisePct: number;
  endsAt: string | null;
}

const INACTIF: EtatBoutiqueLive = { actif: false, remisePct: 0, endsAt: null };

/**
 * Lit l'état du mode live. Si la fin est dépassée, désactive automatiquement
 * le mode. Ne lève jamais : en cas d'erreur (table absente, réseau), le mode
 * est considéré inactif pour ne pas bloquer les paiements.
 */
export async function lireEtatBoutiqueLive(): Promise<EtatBoutiqueLive> {
  try {
    const admin = adminClient();
    const { data } = await admin
      .from("boutique_mode_live")
      .select("actif, remise_pct, ends_at")
      .eq("id", true)
      .maybeSingle();

    if (!data?.actif || !data.ends_at) return INACTIF;

    const fin = new Date(String(data.ends_at)).getTime();
    if (!Number.isFinite(fin) || fin <= Date.now()) {
      await admin
        .from("boutique_mode_live")
        .update({ actif: false, updated_at: new Date().toISOString() })
        .eq("id", true);
      return INACTIF;
    }

    const remise = Math.min(10, Math.max(5, Number(data.remise_pct) || 5));
    return { actif: true, remisePct: remise, endsAt: String(data.ends_at) };
  } catch (erreur) {
    console.error("mode live : lecture impossible", erreur);
    return INACTIF;
  }
}

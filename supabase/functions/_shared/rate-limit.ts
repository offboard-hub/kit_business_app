// Limitation de débit partagée (table edge_rate_limits + RPC consommer_quota).
// Fail-open : une erreur de quota ne doit jamais bloquer une commande ou un support.
export async function consommerQuota(
  admin: any,
  bucket: string,
  limite: number,
  fenetreSecondes: number,
): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc("consommer_quota", {
      p_bucket: bucket,
      p_limite: limite,
      p_fenetre_sec: fenetreSecondes,
    });
    if (error) {
      console.error("rate-limit rpc:", error.message);
      return true;
    }
    return data !== false;
  } catch (e) {
    console.error("rate-limit:", e);
    return true;
  }
}

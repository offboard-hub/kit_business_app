// ============================================================================
//  YOUCAN PAY — tokenisation serveur + lecture des transactions.
//  Le secret privé ne quitte jamais le serveur.
// ============================================================================

export type EnvironnementYoucan = "sandbox" | "live";

export function environnementYoucan(): EnvironnementYoucan {
  return (Deno.env.get("YOUCAN_MODE") ?? "live").trim().toLowerCase() === "sandbox"
    ? "sandbox"
    : "live";
}

export function clePriveeYoucan(): string {
  const nom = environnementYoucan() === "sandbox"
    ? "YOUCAN_SECRET_KEY_SANDBOX"
    : "YOUCAN_SECRET_KEY";
  const cle = (Deno.env.get(nom) ?? "").trim();
  if (!cle) {
    throw new Error(`${nom} n'est pas configurée dans les secrets Supabase.`);
  }
  return cle;
}

export function clePubliqueYoucan(): string {
  const nom = environnementYoucan() === "sandbox"
    ? "YOUCAN_PUBLISHABLE_KEY_SANDBOX"
    : "YOUCAN_PUBLISHABLE_KEY";
  const cle = (Deno.env.get(nom) ?? "").trim();
  if (!cle) {
    throw new Error(`${nom} n'est pas configurée dans les secrets Supabase.`);
  }
  return cle;
}

export function baseTokenizeYoucan(): string {
  return environnementYoucan() === "sandbox"
    ? "https://youcanpay.com/sandbox/api/tokenize"
    : "https://youcanpay.com/api/tokenize";
}

export function baseV2Youcan(): string {
  return environnementYoucan() === "sandbox"
    ? "https://youcanpay.com/sandbox/api/v2"
    : "https://youcanpay.com/api/v2";
}

export interface TokenYoucan {
  tokenId: string;
  transactionId: string | null;
}

export async function tokeniserYoucan(params: {
  montant: number;
  devise: string;
  orderId: string;
  successUrl: string;
  errorUrl: string;
}): Promise<TokenYoucan> {
  const montantCentimes = Math.round(params.montant * 100);
  if (!Number.isFinite(montantCentimes) || montantCentimes < 100) {
    throw new Error("Montant YouCan Pay invalide.");
  }

  const form = new URLSearchParams({
    amount: String(montantCentimes),
    currency: params.devise,
    pri_key: clePriveeYoucan(),
    order_id: params.orderId,
    success_url: params.successUrl,
    error_url: params.errorUrl,
  });

  let reponse: Response;
  try {
    reponse = await fetch(baseTokenizeYoucan(), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (erreur) {
    const message = erreur instanceof Error ? erreur.message : String(erreur);
    throw new Error(`YouCan Pay est injoignable (${message}).`);
  }

  const brut = await reponse.text();
  let donnees: Record<string, unknown> = {};
  try {
    donnees = brut ? (JSON.parse(brut) as Record<string, unknown>) : {};
  } catch {
    donnees = {};
  }

  if (!reponse.ok) {
    const message = String(donnees.message ?? donnees.error ?? `HTTP ${reponse.status}`);
    throw new Error(`YouCan Pay a refusé le paiement : ${message}`);
  }

  // Le token peut être une chaîne (ancienne API) ou un objet { id } (v2).
  const tokenBrut = donnees.token;
  const tokenId = typeof tokenBrut === "string"
    ? tokenBrut
    : String((tokenBrut as Record<string, unknown> | null)?.id ?? "");
  if (!tokenId) throw new Error("YouCan Pay n'a pas renvoyé de token de paiement.");

  return {
    tokenId,
    transactionId: donnees.transaction_id ? String(donnees.transaction_id) : null,
  };
}

export interface TransactionYoucan {
  id: string;
  statut: string;
  /** Montant dans la devise de la transaction (unités majeures). */
  montant: number | null;
  devise: string | null;
  /** Montant d'origine (avant conversion par la carte), si fourni. */
  montantBase: number | null;
  deviseBase: string | null;
  orderId: string | null;
  sandbox: boolean;
}

/** Statuts YouCan Pay considérés comme payés. */
export function transactionYoucanPayee(statut: string): boolean {
  return ["paid", "succeeded", "success", "completed", "captured"].includes(
    (statut ?? "").trim().toLowerCase(),
  );
}

/** Statuts YouCan Pay d'échec ou d'annulation. */
export function transactionYoucanEchouee(statut: string): boolean {
  return ["failed", "declined", "canceled", "cancelled", "expired", "refused"].includes(
    (statut ?? "").trim().toLowerCase(),
  );
}

export interface VerificationYoucan {
  /** Vrai uniquement si une transaction payée existe pour cette commande. */
  paid: boolean;
  /** Statut brut de la transaction (ex. « paid », « canceled », « pending »). */
  statut?: string;
  /** Message prêt à afficher au client en cas de refus. */
  message?: string;
}

/**
 * Vérifie côté serveur qu'une commande YouCan Pay est bien payée.
 * Utilisé par les livraisons ebooks/CV (fallback YouCan des pays non-SasPay).
 */
export async function verifierPaiementYoucan(
  orderId: string,
): Promise<VerificationYoucan> {
  const transaction = await transactionYoucanPourCommande(orderId);
  if (!transaction) {
    return {
      paid: false,
      message:
        "Paiement introuvable. Si vous venez de payer, réessayez dans une minute.",
    };
  }
  if (!transactionYoucanPayee(transaction.statut)) {
    return {
      paid: false,
      statut: transaction.statut,
      message: "Le paiement n’est pas encore confirmé.",
    };
  }
  return { paid: true, statut: transaction.statut };
}

/** Liste les transactions YouCan Pay et retrouve celle d'une commande. */
export async function transactionYoucanPourCommande(
  orderId: string,
): Promise<TransactionYoucan | null> {
  const base = baseV2Youcan();
  const url = new URL(`${base}/transactions`);
  url.searchParams.set("filters[0][field]", "order_id");
  url.searchParams.set("filters[0][value]", orderId);
  url.searchParams.set("limit", "50");

  const auth = btoa(`${clePriveeYoucan()}:`);
  const reponse = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${auth}`,
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!reponse.ok) {
    throw new Error(`YouCan Pay a refusé la lecture de la transaction (HTTP ${reponse.status}).`);
  }

  const donnees = (await reponse.json()) as Record<string, unknown>;
  const lignes = Array.isArray(donnees.data)
    ? donnees.data as Array<Record<string, unknown>>
    : [];
  const candidates = lignes.filter((item) => String(item.order_id ?? "") === orderId);
  if (!candidates.length) return null;

  // Plusieurs transactions possibles (refus puis nouvel essai) : préférer la
  // transaction payée, sinon un échec, sinon la plus récente.
  const ligne = candidates.find((item) =>
    transactionYoucanPayee(String(item.status ?? ""))
  ) ??
    candidates.find((item) => transactionYoucanEchouee(String(item.status ?? ""))) ??
    candidates[0];

  const montantObj = (ligne.amount ?? {}) as Record<string, unknown>;
  // L'API v2 renvoie un « money object » en unités majeures (10.00 = 10,00).
  const montantBrut = Number(montantObj.amount ?? 0);
  const montant = Number.isFinite(montantBrut) ? montantBrut : null;

  const baseObj = (ligne.base_amount ?? {}) as Record<string, unknown>;
  const montantBaseBrut = Number(baseObj.amount ?? 0);
  const montantBase = Number.isFinite(montantBaseBrut) && montantBaseBrut > 0
    ? montantBaseBrut
    : null;

  return {
    id: String(ligne.id ?? ""),
    statut: String(ligne.status ?? "").toLowerCase(),
    montant,
    devise: montantObj.currency ? String(montantObj.currency).toUpperCase() : null,
    montantBase,
    deviseBase: baseObj.currency ? String(baseObj.currency).toUpperCase() : null,
    orderId: ligne.order_id ? String(ligne.order_id) : null,
    sandbox: false,
  };
}

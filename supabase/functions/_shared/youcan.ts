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

  const token = (donnees.token ?? {}) as Record<string, unknown>;
  const tokenId = String(token.id ?? "");
  if (!tokenId) throw new Error("YouCan Pay n'a pas renvoyé de token de paiement.");

  return {
    tokenId,
    transactionId: donnees.transaction_id ? String(donnees.transaction_id) : null,
  };
}

export interface TransactionYoucan {
  id: string;
  statut: string;
  montant: number | null;
  devise: string | null;
  orderId: string | null;
  sandbox: boolean;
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
  const ligne = lignes.find((item) => String(item.order_id ?? "") === orderId);
  if (!ligne) return null;

  const montantObj = (ligne.amount ?? {}) as Record<string, unknown>;
  const montant = Number(montantObj.amount ?? 0);

  return {
    id: String(ligne.id ?? ""),
    statut: String(ligne.status ?? "").toLowerCase(),
    montant: Number.isFinite(montant) ? montant : null,
    devise: montantObj.currency ? String(montantObj.currency).toUpperCase() : null,
    orderId: ligne.order_id ? String(ligne.order_id) : null,
    sandbox: false,
  };
}

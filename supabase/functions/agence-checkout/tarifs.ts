// ============================================================================
//  Studio Agence — calcul des tarifs d'abonnement (fonctions pures).
//
//  ⚠️ Source de vérité : table `pricing_plans` (seed migration 03500).
//  Le client n'envoie JAMAIS de montant : tout est recalculé ici.
//
//  Règles :
//    - mensuel  : prix public (MAD / FCFA / EUR / USD) ;
//    - annuel   : TOTAL = 12 × prix mensuel × (1 − remise_annuelle_pct/100),
//                 soit −20 % → 3 744 / 8 544 / 17 184 MAD,
//                 240 000 / 528 000 / 1 104 000 FCFA,
//                 374,40 / 854,40 / 1 718,40 EUR ou USD ;
//    - SasPay (pays.route='saspay') : FCFA (XOF côté API), sans conversion ;
//    - YouCan : Maroc → MAD ; pays de devise locale EUR → EUR ; sinon USD ;
//    - bascule : SasPay → YouCan en USD ; YouCan → SasPay en FCFA.
// ============================================================================

export type BillingTarif = "mensuel" | "annuel";
export type DeviseTarif = "MAD" | "FCFA" | "EUR" | "USD";
export type ProviderTarif = "saspay" | "youcan";

export interface PlanTarif {
  code: string;
  nom?: string;
  prix_mad: number;
  prix_fcfa: number;
  prix_eur: number;
  prix_usd: number;
  remise_annuelle_pct?: number | null;
}

export interface PaysTarif {
  /** Route de paiement : 'saspay' pour les 23 pays SasPay, sinon 'paddle' (YouCan). */
  route: string;
  code: string;
  /** Devise locale réelle du pays (ex. EUR, USD, MAD, NGN). */
  devise: string;
}

export interface Tarif {
  provider: ProviderTarif;
  montant: number;
  devise: DeviseTarif;
}

/** Arrondi à 2 décimales (évite les artefacts flottants type 374.40000000000003). */
export function arrondir2(valeur: number): number {
  return Math.round((valeur + Number.EPSILON) * 100) / 100;
}

/**
 * Montant d'un forfait pour une facturation et une devise données.
 * Le montant annuel est le TOTAL encaissé (12 mois remisés).
 */
export function montantPlan(
  plan: PlanTarif,
  billing: BillingTarif,
  devise: DeviseTarif,
): number {
  const prix = {
    MAD: plan.prix_mad,
    FCFA: plan.prix_fcfa,
    EUR: plan.prix_eur,
    USD: plan.prix_usd,
  }[devise];
  const base = Number(prix);
  if (!Number.isFinite(base) || base < 0) {
    throw new Error("Tarif du forfait invalide.");
  }
  if (billing === "mensuel") return arrondir2(base);

  const remise = Math.min(100, Math.max(0, Number(plan.remise_annuelle_pct ?? 20)));
  const total = base * 12 * (1 - remise / 100);
  // MAD et FCFA sont des devises sans décimales ; EUR/USD conservent 2 décimales.
  return devise === "MAD" || devise === "FCFA" ? Math.round(total) : arrondir2(total);
}

/** Devise facturée selon le pays (route SasPay → FCFA ; Maroc → MAD ; EUR → EUR ; sinon USD). */
export function devisePourPays(
  route: string,
  paysCode: string,
  deviseLocale: string,
): DeviseTarif {
  if (String(route ?? "").trim().toLowerCase() === "saspay") return "FCFA";
  if (String(paysCode ?? "").trim().toUpperCase() === "MA") return "MAD";
  if (String(deviseLocale ?? "").trim().toUpperCase() === "EUR") return "EUR";
  return "USD";
}

/** Tarif principal (passerelle choisie par le routage du pays). */
export function tarifPourPays(
  plan: PlanTarif,
  billing: BillingTarif,
  pays: PaysTarif,
): Tarif {
  const devise = devisePourPays(pays.route, pays.code, pays.devise);
  return {
    provider: String(pays.route ?? "").trim().toLowerCase() === "saspay" ? "saspay" : "youcan",
    montant: montantPlan(plan, billing, devise),
    devise,
  };
}

/**
 * Tarif de repli si la passerelle principale échoue :
 *  - SasPay → YouCan en USD (montant USD du plan) ;
 *  - YouCan → SasPay en FCFA (montant FCFA du plan).
 */
export function tarifAlternatif(
  plan: PlanTarif,
  billing: BillingTarif,
  primaire: Tarif,
): Tarif {
  if (primaire.provider === "saspay") {
    return { provider: "youcan", montant: montantPlan(plan, billing, "USD"), devise: "USD" };
  }
  return { provider: "saspay", montant: montantPlan(plan, billing, "FCFA"), devise: "FCFA" };
}

/**
 * URL de la page de paiement hébergée YouCan Pay.
 * ⚠️ Le compte YouCan actuel refuse cette page (« Please update your account
 * success URL or error URL ») : conservée pour référence, non utilisée par
 * agence-checkout qui passe par la page embarquée `youcanpay.html` (yp.js).
 */
export function urlPaiementYoucan(tokenId: string, sandbox: boolean): string {
  const base = sandbox
    ? "https://youcanpay.com/sandbox/payment-form"
    : "https://youcanpay.com/payment-form";
  return `${base}/${encodeURIComponent(tokenId)}?lang=fr`;
}

/**
 * URL de la page locale de paiement embarqué YouCan (yp.js), avec URLs de
 * retour personnalisées (same-origin) : `retour` (succès) et `retour_ko` (échec).
 * `web/youcanpay.html` ne les utilise que si elles sont présentes ; les flux
 * kits/ebooks existants (sans ces paramètres) conservent leur comportement.
 */
export function urlPaiementYoucanEmbarque(params: {
  base: string;
  tokenId: string;
  clePublique: string;
  orderId: string;
  retour: string;
  retourKo: string;
}): string {
  const query = new URLSearchParams({
    token: params.tokenId,
    key: params.clePublique,
    order: params.orderId,
    retour: params.retour,
    retour_ko: params.retourKo,
  });
  return `${params.base.replace(/\/+$/, "")}/youcanpay.html?${query.toString()}`;
}

/** Devise à transmettre à l'API SasPay (code ISO : FCFA → XOF). */
export function deviseApiSaspay(devise: string): string {
  return String(devise ?? "").trim().toUpperCase() === "FCFA" ? "XOF" : String(devise ?? "").trim().toUpperCase();
}

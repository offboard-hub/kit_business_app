// ============================================================================
//  PRIX ET CONVERSIONS — source de vérité des montants facturés.
//
//  • Kits métiers : prix de référence en XOF / FCFA (3 000 / 5 000 / 7 000).
//  • Studio Live  : 10 USD pour 30 jours (source de vérité).
//  • SasPay       : montant converti dans la devise locale du pays.
//  • Paddle       : montant en USD (par défaut pour tous les pays Paddle), avec
//                   une conversion locale purement indicative.
//
//  Les arrondis reproduisent exactement ceux de `lib/core/pricing.dart`
//  (`Prix.arrondir`) : le montant affiché par le frontend et celui facturé par
//  le serveur doivent être identiques.
//
//  ⚠️ Aucun montant envoyé par le client n'est utilisé : tout est recalculé ici.
// ============================================================================

import {
  DEVISES_ENTIERES,
  SYMBOLES_DEVISES,
  convertirDepuisXof,
  deviseLocale,
  devisePaddle,
  deviseYoucanProduit,
  estPaysSasPay,
  taux,
} from "./countries.ts";

export type TypeProduit = "prompt" | "sheet" | "livre" | "site" | "pack";
export type TypeAchat = "kit" | "studio";

/** Tarifs de référence des kits, en XOF (FCFA). */
export const PRIX_KITS_XOF: Record<TypeProduit, number> = {
  prompt: 3000,
  // `sheet` et `site` ne sont plus vendus : les tarifs restent pour les
  // commandes passées et l'affichage historique.
  sheet: 3500,
  livre: 5000,
  site: 3500,
  pack: 7000,
};

/** Studio Live : prix de référence en USD pour 30 jours. */
export const PRIX_STUDIO_USD = 10;

/** Équivalent XOF de 10 USD au taux de référence (10 / 0,00165 ≈ 6061). */
export const PRIX_STUDIO_XOF = 6061;

/** Durée d'un abonnement Studio Live. */
export const DUREE_STUDIO_JOURS = 30;

export const LIBELLES_OFFRES: Record<TypeProduit, string> = {
  prompt: "Prompts IA",
  sheet: "Sheet Automatisé",
  livre: "Livre Stratégique",
  site: "Site vitrine",
  pack: "Pack Complet",
};

export const LIBELLE_STUDIO = "Studio Live";

/** Libellé commercial d'une offre (ou du Studio Live). */
export function libelleOffre(produit: TypeProduit | string | null | undefined): string {
  if (produit === "studio") return LIBELLE_STUDIO;
  if (produit && produit in LIBELLES_OFFRES) {
    return LIBELLES_OFFRES[produit as TypeProduit];
  }
  return LIBELLE_STUDIO;
}

/** Vrai si la chaîne est un type de kit valide. */
export function estTypeProduit(valeur: string | null | undefined): valeur is TypeProduit {
  return valeur === "prompt" || valeur === "sheet" || valeur === "livre" ||
    valeur === "site" || valeur === "pack";
}

// ----------------------------------------------------------------------------
//  PRIX FIXES (prix psychologiques) — miroir de `prixFixes` (lib/core/pricing.dart)
// ----------------------------------------------------------------------------

export type ProduitFixe =
  | "kit_prompt"
  | "kit_livre"
  | "kit_pack"
  | "ebook_entretien"
  | "ebook_maroc"
  | "cv"
  | "cv_lettre"
  | "cv_pack";

export interface PrixFixe {
  /** Prix de référence FCFA (SasPay) — montants FCFA inchangés. */
  xof: number;
  /** Prix entier en MAD (YouCan Pay Maroc). */
  mad: number;
  /** Prix en EUR (zone euro, YouCan Pay). */
  eur: number;
  /** Prix en USD (reste du monde, YouCan Pay). */
  usd: number;
}

export const PRIX_FIXES: Record<ProduitFixe, PrixFixe> = {
  kit_prompt: { xof: 3000, mad: 49, eur: 4.9, usd: 4.9 },
  kit_livre: { xof: 5000, mad: 79, eur: 7.9, usd: 7.9 },
  kit_pack: { xof: 7000, mad: 119, eur: 11.9, usd: 11.9 },
  ebook_entretien: { xof: 1000, mad: 19, eur: 2.9, usd: 2.9 },
  ebook_maroc: { xof: 2378, mad: 39, eur: 3.9, usd: 3.9 },
  cv: { xof: 2000, mad: 39, eur: 3.9, usd: 3.9 },
  cv_lettre: { xof: 3000, mad: 59, eur: 5.9, usd: 5.9 },
  cv_pack: { xof: 4549, mad: 89, eur: 8.9, usd: 8.9 },
};

/** Produit à prix fixe correspondant à un type de kit en vente. */
export function produitFixeKit(
  produit: TypeProduit | string | null | undefined,
): ProduitFixe | null {
  if (produit === "prompt") return "kit_prompt";
  if (produit === "livre") return "kit_livre";
  if (produit === "pack") return "kit_pack";
  return null;
}

/** Remise mode live (5 à 10 %) appliquée au seul Pack Complet. */
function pourcentageRemiseLive(
  produit: ProduitFixe,
  prixXofOverride?: number,
): number {
  if (produit !== "kit_pack" || prixXofOverride === undefined) return 0;
  const base = PRIX_FIXES[produit].xof;
  if (
    !Number.isFinite(prixXofOverride) || prixXofOverride >= base ||
    prixXofOverride <= 0
  ) {
    return 0;
  }
  return Math.min(10, Math.max(0, Math.round((1 - prixXofOverride / base) * 100)));
}

/** Remise sur un prix fixe : entier en MAD, centimes entiers en EUR/USD. */
function appliquerRemiseFixe(
  montant: number,
  remisePct: number,
  devise: string,
): number {
  const pct = Math.min(100, Math.max(0, Math.round(Number(remisePct) || 0)));
  if (pct <= 0) return montant;
  if (DEVISES_ENTIERES.has(devise) || devise === "MAD") {
    return Math.round((montant * (100 - pct)) / 100);
  }
  const centimes = Math.round(montant * 100);
  return Math.round((centimes * (100 - pct)) / 100) / 100;
}

function montantFixeDevise(
  produit: ProduitFixe,
  devise: "MAD" | "EUR" | "USD",
): number {
  const fixe = PRIX_FIXES[produit];
  if (devise === "MAD") return fixe.mad;
  if (devise === "EUR") return fixe.eur;
  return fixe.usd;
}

export interface MontantFixe {
  montant: number;
  devise: "MAD" | "EUR" | "USD";
  montantIndicatif: number | null;
  deviseIndicative: string | null;
}

/**
 * Tarif YouCan Pay d'un produit à prix fixe (hors pays SasPay) :
 * MAD entier au Maroc, EUR en zone euro, USD ailleurs.
 * `prixXofOverride` ne sert qu'à déduire une éventuelle remise mode live
 * (Pack Complet) et à calculer la conversion locale indicative.
 */
export function montantFixeYoucan(
  produit: ProduitFixe,
  paysCode: string,
  prixXofOverride?: number,
): MontantFixe {
  const fixe = PRIX_FIXES[produit];
  const devise = deviseYoucanProduit(paysCode);
  const remise = pourcentageRemiseLive(produit, prixXofOverride);
  const montant = appliquerRemiseFixe(
    montantFixeDevise(produit, devise),
    remise,
    devise,
  );
  const reference = prixXofOverride ?? fixe.xof;
  const local = deviseLocale(paysCode);
  const indicatif = local === devise
    ? null
    : arrondirPrix(convertirDepuisXof(reference, local), local);
  return {
    montant,
    devise,
    montantIndicatif: indicatif,
    deviseIndicative: indicatif === null ? null : local,
  };
}

/**
 * Tarif du livre Ebook Maroc « Apprendre l'anglais avec Darija ».
 * Tunnel YouCan-only existant : 39 MAD au Maroc (et pour les pays SasPay,
 * comportement historique conservé), 3,90 EUR en zone euro, 3,90 USD ailleurs.
 */
export function tarifEbookMaroc(
  paysCode: string,
): { montant: number; devise: string } {
  const code = (paysCode ?? "").trim().toUpperCase() || "MA";
  if (code === "MA" || estPaysSasPay(code)) {
    return { montant: PRIX_FIXES.ebook_maroc.mad, devise: "MAD" };
  }
  const devise = deviseYoucanProduit(code);
  return {
    montant: devise === "EUR"
      ? PRIX_FIXES.ebook_maroc.eur
      : PRIX_FIXES.ebook_maroc.usd,
    devise,
  };
}

/**
 * Montant SasPay du livre Ebook Africa : 1 000 FCFA inchangés en XOF/XAF,
 * conversion dans la devise locale pour les autres pays SasPay.
 */
export function montantSasPayEbookEntretien(paysCode: string): MontantSasPay {
  const devise = deviseLocale(paysCode);
  return {
    montant: arrondirPrix(
      convertirDepuisXof(PRIX_FIXES.ebook_entretien.xof, devise),
      devise,
    ),
    devise,
  };
}

/**
 * Montant SasPay d'un CV Africa : 2 000 / 3 000 / 4 549 FCFA exacts en
 * XOF/XAF (pas d'arrondi commercial), conversion locale sinon.
 */
export function montantSasPayCv(
  offre: "cv" | "cv_lettre" | "pack",
  paysCode: string,
): MontantSasPay {
  const produit: ProduitFixe = offre === "pack"
    ? "cv_pack"
    : offre === "cv_lettre"
    ? "cv_lettre"
    : "cv";
  const xof = PRIX_FIXES[produit].xof;
  const devise = deviseLocale(paysCode);
  return {
    montant: devise === "XOF" || devise === "XAF"
      ? xof
      : arrondirPrix(convertirDepuisXof(xof, devise), devise),
    devise,
  };
}

/**
 * Prix de référence en XOF d'un achat.
 * Studio Live : 6061 XOF (équivalent de 10 USD).
 */
export function prixReferenceXof(
  kind: TypeAchat,
  produit: TypeProduit | string | null | undefined,
): number {
  if (kind === "studio") return PRIX_STUDIO_XOF;
  if (!estTypeProduit(produit)) {
    throw new Error("Offre inconnue : impossible de calculer le prix.");
  }
  return PRIX_KITS_XOF[produit];
}

/**
 * Prix effectif d'un kit pendant le mode live : le Pack Complet bénéficie
 * d'une remise de 5 à 10 %. Les autres offres ne changent pas.
 */
export function prixEffectifXof(produit: TypeProduit, remisePct: number): number {
  const base = PRIX_KITS_XOF[produit];
  const remise = Math.min(10, Math.max(0, Math.round(Number(remisePct) || 0)));
  if (produit !== "pack" || remise <= 0) return base;
  return Math.max(1, Math.round((base * (100 - remise)) / 100));
}

/**
 * Arrondi commercial — copie conforme de `Prix.arrondir` (frontend) :
 *  - devises « entières » : 500 si ≥ 10 000, 100 si ≥ 1 000, sinon entier ;
 *  - autres devises : deux décimales.
 */
export function arrondirPrix(montant: number, devise: string): number {
  const valeur = Number.isFinite(montant) ? montant : 0;
  const code = (devise ?? "").toUpperCase();
  if (DEVISES_ENTIERES.has(code)) {
    if (valeur >= 10_000) return Math.round(valeur / 500) * 500;
    if (valeur >= 1_000) return Math.round(valeur / 100) * 100;
    return Math.round(valeur);
  }
  return Math.round(valeur * 100) / 100;
}

function grouper(chiffres: string): string {
  let resultat = "";
  for (let i = 0; i < chiffres.length; i++) {
    if (i > 0 && (chiffres.length - i) % 3 === 0) resultat += " ";
    resultat += chiffres[i];
  }
  return resultat;
}

/**
 * Formate un montant en français : « 9 000 FCFA », « 13,72 € », « 14,85 $ »,
 * « 23 000 NGN ». Reproduit `Prix.formater` (frontend).
 */
export function formaterMontant(montant: number, devise: string): string {
  const code = (devise ?? "").toUpperCase();
  const valeur = Number.isFinite(montant) ? montant : 0;
  // MAD : prix entier (« 39 DH », jamais « 39,00 DH ») ; un montant MAD
  // fractionnaire historique (Studio Live : 99,39 DH) garde ses décimales.
  const madEntier = code === "MAD" && Number.isInteger(valeur);
  const entier = DEVISES_ENTIERES.has(code) || madEntier;
  const texte = entier ? String(Math.round(valeur)) : valeur.toFixed(2);
  const morceaux = texte.split(".");
  const decimales = morceaux.length > 1 ? `,${morceaux[1]}` : "";
  const symbole = SYMBOLES_DEVISES[code] ?? code;
  return `${grouper(morceaux[0])}${decimales} ${symbole}`;
}

export interface MontantSasPay {
  montant: number;
  devise: string;
}

/**
 * Montant à facturer via SasPay, dans la devise locale du pays.
 * Le pays doit être un pays SasPay (validé en amont par l'appelant).
 */
export function montantSasPay(
  kind: TypeAchat,
  produit: TypeProduit | string | null | undefined,
  paysCode: string,
  prixXofOverride?: number,
): MontantSasPay {
  const devise = deviseLocale(paysCode);
  const reference = prixXofOverride ?? prixReferenceXof(kind, produit);
  return {
    montant: arrondirPrix(convertirDepuisXof(reference, devise), devise),
    devise,
  };
}

export interface MontantPaddle {
  /** Montant réellement facturé par Paddle (USD par défaut). */
  montant: number;
  /** Devise de facturation Paddle. */
  devise: string;
  /** Conversion locale indicative (null si la devise locale est identique). */
  montantIndicatif: number | null;
  deviseIndicative: string | null;
}

/**
 * Montant à facturer via Paddle : USD par défaut pour tous les pays Paddle.
 * Pour le Studio Live, la conversion part de 10 USD ; la conversion locale
 * indicative reste calculée sur l'équivalent XOF (6061) comme le frontend.
 */
export function montantPaddle(
  kind: TypeAchat,
  produit: TypeProduit | string | null | undefined,
  paysCode: string,
  prixXofOverride?: number,
): MontantPaddle {
  const devise = devisePaddle(paysCode);
  const local = deviseLocale(paysCode);

  // Studio Live : inchangé (10 USD / 30 jours, converti comme le frontend).
  if (kind === "studio") {
    const montant = arrondirPrix(
      (PRIX_STUDIO_USD / taux("USD")) * taux(devise),
      devise,
    );
    const indicatif = local === devise
      ? null
      : arrondirPrix(convertirDepuisXof(PRIX_STUDIO_XOF, local), local);
    return {
      montant,
      devise,
      montantIndicatif: indicatif,
      deviseIndicative: indicatif === null ? null : local,
    };
  }

  // Kits en vente : prix psychologique fixe en USD (Paddle facture en USD).
  const fixe = produitFixeKit(produit);
  if (fixe) {
    const base = PRIX_FIXES[fixe];
    const remise = pourcentageRemiseLive(fixe, prixXofOverride);
    const montant = appliquerRemiseFixe(base.usd, remise, devise);
    const reference = prixXofOverride ?? base.xof;
    const indicatif = local === devise
      ? null
      : arrondirPrix(convertirDepuisXof(reference, local), local);
    return {
      montant,
      devise,
      montantIndicatif: indicatif,
      deviseIndicative: indicatif === null ? null : local,
    };
  }

  // Offres retirées / montants historiques : conversion de compatibilité.
  const reference = prixXofOverride ?? prixReferenceXof("kit", produit);
  const montant = arrondirPrix(convertirDepuisXof(reference, devise), devise);
  const indicatif = local === devise
    ? null
    : arrondirPrix(convertirDepuisXof(reference, local), local);
  return {
    montant,
    devise,
    montantIndicatif: indicatif,
    deviseIndicative: indicatif === null ? null : local,
  };
}

/** Devise YouCan Pay : MAD au Maroc, USD partout ailleurs
 *  (la devise locale reste indicative). */
export function deviseYoucan(paysCode: string): "MAD" | "USD" {
  return (paysCode ?? "").trim().toUpperCase() === "MA" ? "MAD" : "USD";
}

export interface MontantYoucan {
  montant: number;
  devise: string;
  montantIndicatif: number | null;
  deviseIndicative: string | null;
}

/** Montant à facturer via YouCan Pay. */
export function montantYoucan(
  kind: TypeAchat,
  produit: TypeProduit | string | null | undefined,
  paysCode: string,
  prixXofOverride?: number,
): MontantYoucan {
  // Studio Live : inchangé (10 USD / 30 jours, MAD au Maroc / USD ailleurs).
  if (kind === "studio") {
    const devise = deviseYoucan(paysCode);
    const local = deviseLocale(paysCode);
    const montant = arrondirPrix(
      (PRIX_STUDIO_USD / taux("USD")) * taux(devise),
      devise,
    );
    const indicatif = local === devise
      ? null
      : arrondirPrix(convertirDepuisXof(PRIX_STUDIO_XOF, local), local);
    return {
      montant,
      devise,
      montantIndicatif: indicatif,
      deviseIndicative: indicatif === null ? null : local,
    };
  }

  // Kits en vente : prix psychologique fixe (MAD entier, EUR zone euro, USD ailleurs).
  const fixe = produitFixeKit(produit);
  if (fixe) return montantFixeYoucan(fixe, paysCode, prixXofOverride);

  // Offres retirées (sheet/site) ou montants historiques : compatibilité.
  // La devise suit la même route produit (MAD/EUR/USD) ; MAD est arrondi entier.
  const devise = deviseYoucanProduit(paysCode);
  const local = deviseLocale(paysCode);
  const reference = prixXofOverride ?? prixReferenceXof(kind, produit);
  const brut = arrondirPrix(convertirDepuisXof(reference, devise), devise);
  const montant = devise === "MAD" ? Math.round(brut) : brut;
  const indicatif = local === devise
    ? null
    : arrondirPrix(convertirDepuisXof(reference, local), local);

  return {
    montant,
    devise,
    montantIndicatif: indicatif,
    deviseIndicative: indicatif === null ? null : local,
  };
}

/** Libellé du produit pour les emails et les descriptions de paiement. */
export function descriptionAchat(
  kind: TypeAchat,
  produit: TypeProduit | string | null | undefined,
  metier: string,
  nomProjet: string,
): string {
  if (kind === "studio") {
    return `Studio Live ${DUREE_STUDIO_JOURS} jours — ${nomProjet}`;
  }
  return `Kit ${metier} — ${libelleOffre(produit)} (${nomProjet})`;
}

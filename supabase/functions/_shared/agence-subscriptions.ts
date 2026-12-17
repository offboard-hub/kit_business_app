// ============================================================================
//  Studio Agence — cycle de vie des abonnements (`subscriptions`).
//
//  • Fonctions pures (durée, échéance, devises, contrôle des montants) :
//    testables hors Deno/Edge (Node --experimental-strip-types).
//  • Fonctions base (activation, pause/reprise des agents) : utilisées par
//    agence-checkout, youcanpay-webhook, saspay-webhook et
//    agence-subscription-cron.
//
//  Règles métier :
//    - billing 'mensuel'  → 30 jours ; 'annuel' → 365 jours ;
//    - montant stocké = TOTAL encaissé (annuel = 12 × mensuel × 0,80) ;
//    - devise 'FCFA' = XOF (SasPay attend le code ISO XOF) ;
//    - tolérance : 1 unité pour XOF/XAF/XPF, 0,02 sinon.
// ============================================================================

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const ADMIN_EMAIL = "fadimatatoure351@gmail.com";
export const DUREE_JOURS_MENSUEL = 30;
export const DUREE_JOURS_ANNUEL = 365;

export type BillingAgence = "mensuel" | "annuel";

export interface SubscriptionAgence {
  id: string;
  tenant_id: string;
  plan_id: string;
  billing: string;
  montant: number;
  devise: string;
  provider: string | null;
  status: string;
  starts_at: string | null;
  expires_at: string | null;
  reminder_sent: boolean;
  reminder_j0_sent: boolean;
  payment_ref: string | null;
  paid_at: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Vrai si la valeur est une facturation valide ('mensuel' | 'annuel'). */
export function estBillingAgence(valeur: unknown): valeur is BillingAgence {
  const v = String(valeur ?? "").trim().toLowerCase();
  return v === "mensuel" || v === "annuel";
}

/** Durée d'un abonnement : 30 jours (mensuel) ou 365 jours (annuel). */
export function dureeJoursAgence(billing: string): number {
  return String(billing ?? "").trim().toLowerCase() === "annuel"
    ? DUREE_JOURS_ANNUEL
    : DUREE_JOURS_MENSUEL;
}

/** Échéance d'un abonnement à partir d'une date de départ. */
export function echeanceAgence(depart: Date, billing: string): Date {
  return new Date(depart.getTime() + dureeJoursAgence(billing) * 86400000);
}

/** Code ISO d'une devise : FCFA (affichage) → XOF (API SasPay). */
export function deviseIso(devise: string): string {
  const d = String(devise ?? "").trim().toUpperCase();
  return d === "FCFA" ? "XOF" : d;
}

/** Deux devises sont-elles équivalentes (FCFA ≡ XOF) ? */
export function devisesEquivalentes(a: string, b: string): boolean {
  return deviseIso(a) === deviseIso(b);
}

/** Tolérance d'arrondi sur un montant (1 unité pour les devises entières). */
export function toleranceMontant(devise: string): number {
  return ["XOF", "XAF", "XPF"].includes(deviseIso(devise)) ? 1 : 0.02;
}

/** Le montant reçu couvre-t-il le montant attendu (à la tolérance près) ? */
export function montantSuffisant(
  montantRecu: number,
  attendu: number,
  devise: string,
): boolean {
  if (!Number.isFinite(montantRecu) || !Number.isFinite(attendu) || attendu <= 0) {
    return false;
  }
  return montantRecu + toleranceMontant(devise) >= attendu;
}

export interface VerificationMontant {
  ok: boolean;
  montant: number | null;
  devise: string | null;
  raison?: "montant_absent" | "devise" | "montant_insuffisant";
}

/**
 * Contrôle du montant YouCan Pay (webhook) :
 *  - `base_amount` / `base_currency` = montant d'origine avant conversion carte ;
 *  - sinon `amount` est en centimes (unités mineures) et `currency` sa devise.
 */
export function verifierMontantYoucan(
  transaction: Record<string, unknown>,
  attendu: number,
  deviseAttendue: string,
): VerificationMontant {
  const baseBrut = Number(transaction.base_amount ?? transaction.baseAmount ?? NaN);
  const baseDevise = String(
    transaction.base_currency ?? transaction.baseCurrency ?? "",
  ).trim().toUpperCase();
  if (
    Number.isFinite(baseBrut) && baseBrut > 0 && baseDevise &&
    devisesEquivalentes(baseDevise, deviseAttendue)
  ) {
    // Certaines intégrations expriment base_amount en unités majeures,
    // d'autres en centimes : on retient la valeur cohérente avec l'attendu.
    const montant = Math.abs(baseBrut - attendu) <= Math.abs(baseBrut / 100 - attendu)
      ? baseBrut
      : baseBrut / 100;
    return montantSuffisant(montant, attendu, deviseAttendue)
      ? { ok: true, montant, devise: baseDevise }
      : {
        ok: false,
        montant,
        devise: baseDevise,
        raison: "montant_insuffisant",
      };
  }

  const centimes = Number(transaction.amount ?? NaN);
  const devise = String(transaction.currency ?? "").trim().toUpperCase();
  if (!Number.isFinite(centimes) || centimes <= 0 || !devise) {
    return { ok: false, montant: null, devise: null, raison: "montant_absent" };
  }
  const montant = centimes / 100;
  if (!devisesEquivalentes(devise, deviseAttendue)) {
    return { ok: false, montant, devise, raison: "devise" };
  }
  return montantSuffisant(montant, attendu, deviseAttendue)
    ? { ok: true, montant, devise }
    : { ok: false, montant, devise, raison: "montant_insuffisant" };
}

/**
 * Contrôle du montant SasPay (webhook) : `amount` est en unités majeures,
 * la devise est un code ISO (XOF, XAF, NGN…) ou « FCFA ».
 */
export function verifierMontantSaspay(
  data: Record<string, unknown>,
  attendu: number,
  deviseAttendue: string,
): VerificationMontant {
  const paiement = (data.payment ?? data.transaction ?? {}) as Record<string, unknown>;
  const montantBrut = data.amount ?? data.montant ?? data.total ?? data.amount_paid ??
    paiement.amount ?? paiement.total ?? paiement.montant ?? data.charged;
  const deviseBrute = data.currency ?? data.devise ?? paiement.currency ??
    paiement.devise ?? "";
  const montant = Number(String(montantBrut ?? "").replace(",", "."));
  const devise = String(deviseBrute ?? "").trim().toUpperCase();

  if (!Number.isFinite(montant) || montant <= 0 || !devise) {
    return { ok: false, montant: null, devise: null, raison: "montant_absent" };
  }
  if (!devisesEquivalentes(devise, deviseAttendue)) {
    return { ok: false, montant, devise, raison: "devise" };
  }
  return montantSuffisant(montant, attendu, deviseAttendue)
    ? { ok: true, montant, devise }
    : { ok: false, montant, devise, raison: "montant_insuffisant" };
}

// ----------------------------------------------------------------------------
//  BASE DE DONNÉES
// ----------------------------------------------------------------------------

/** Charge un abonnement Studio Agence par son id (null si introuvable). */
export async function chargerSubscriptionAgence(
  admin: SupabaseClient,
  id: string,
): Promise<SubscriptionAgence | null> {
  const { data, error } = await admin
    .from("subscriptions")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("agence-subscriptions : lecture impossible", error.message);
    return null;
  }
  return (data as SubscriptionAgence | null) ?? null;
}

/**
 * Retrouve un abonnement Studio Agence par la référence de session SasPay
 * (`payment_ref` = id de session de checkout) quand le webhook ne fournit que
 * l'identifiant de session.
 */
export async function chargerSubscriptionAgenceParRef(
  admin: SupabaseClient,
  ref: string,
): Promise<SubscriptionAgence | null> {
  if (!ref) return null;
  const { data, error } = await admin
    .from("subscriptions")
    .select("*")
    .eq("payment_ref", ref)
    .eq("provider", "saspay")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) {
    console.error("agence-subscriptions : lecture par référence impossible", error.message);
    return null;
  }
  return (((data ?? [])[0]) as SubscriptionAgence | undefined) ?? null;
}

/**
 * Réactive les agents mis en pause uniquement pour cause d'échéance
 * d'abonnement (marqueur `config.pause_raison = 'abonnement_expire'`).
 * Les agents mis en pause manuellement par le client restent en pause.
 */
export async function reactiverAgentsAgence(
  admin: SupabaseClient,
  tenantId: string,
): Promise<number> {
  const { data: agents } = await admin
    .from("agence_agents")
    .select("id,config")
    .eq("tenant_id", tenantId)
    .eq("statut", "pause");
  let reactives = 0;
  for (const a of (agents ?? []) as Array<{ id: string; config?: Record<string, unknown> | null }>) {
    const config = (a.config ?? {}) as Record<string, unknown>;
    if (String(config.pause_raison ?? "") !== "abonnement_expire") continue;
    const { pause_raison: _pause, ...reste } = config;
    const { error } = await admin
      .from("agence_agents")
      .update({ statut: "actif", config: reste })
      .eq("id", a.id);
    if (!error) reactives++;
  }
  return reactives;
}

/**
 * Met en pause les agents actifs d'un tenant dont l'abonnement vient d'expirer,
 * sans supprimer aucune donnée. Le marqueur permet de les rouvrir au
 * renouvellement (sans toucher aux pauses volontaires).
 */
export async function mettreAgentsEnPauseAgence(
  admin: SupabaseClient,
  tenantId: string,
): Promise<number> {
  const { data: agents } = await admin
    .from("agence_agents")
    .select("id,config")
    .eq("tenant_id", tenantId)
    .eq("statut", "actif");
  let pauses = 0;
  for (const a of (agents ?? []) as Array<{ id: string; config?: Record<string, unknown> | null }>) {
    const config = {
      ...((a.config ?? {}) as Record<string, unknown>),
      pause_raison: "abonnement_expire",
    };
    const { error } = await admin
      .from("agence_agents")
      .update({ statut: "pause", config })
      .eq("id", a.id);
    if (!error) pauses++;
  }
  return pauses;
}

export interface ResultatActivation {
  ok: boolean;
  dejaActive?: boolean;
  expiresAt?: string;
  error?: string;
}

/**
 * Active un abonnement payé (idempotent) :
 *  - status='active', starts_at=now, expires_at=now+30j/365j, paid_at=now ;
 *  - met à jour le plan/statut du tenant ;
 *  - rouvre les agents mis en pause par l'échéance précédente.
 * Si l'abonnement est déjà actif et non expiré, ne prolonge rien.
 */
export async function activerSubscriptionAgence(
  admin: SupabaseClient,
  sub: SubscriptionAgence,
  options: { paymentRef?: string | null } = {},
): Promise<ResultatActivation> {
  const maintenant = new Date();
  if (
    sub.status === "active" && sub.expires_at &&
    new Date(sub.expires_at).getTime() > maintenant.getTime()
  ) {
    return { ok: true, dejaActive: true, expiresAt: sub.expires_at };
  }

  const expiresAt = echeanceAgence(maintenant, sub.billing).toISOString();
  const { error } = await admin
    .from("subscriptions")
    .update({
      status: "active",
      starts_at: maintenant.toISOString(),
      expires_at: expiresAt,
      paid_at: maintenant.toISOString(),
      payment_ref: options.paymentRef ?? sub.payment_ref ?? null,
      reminder_sent: false,
      reminder_j0_sent: false,
    })
    .eq("id", sub.id);
  if (error) {
    console.error("agence-subscriptions : activation impossible", error.message);
    return { ok: false, error: error.message };
  }

  await admin
    .from("agence_tenants")
    .update({ plan: sub.plan_id, statut: "actif" })
    .eq("id", sub.tenant_id);
  await reactiverAgentsAgence(admin, sub.tenant_id);

  return { ok: true, expiresAt };
}

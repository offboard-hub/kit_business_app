// ============================================================================
//  agence-checkout — paiement d'un abonnement Studio Agence (Starter/Business/Scale).
//  Déployée avec --no-verify-jwt (appel public depuis /studio-agence).
//
//  • Le montant est TOUJOURS recalculé côté serveur depuis `pricing_plans` :
//    aucun champ montant/prix/devise envoyé par le client n'est lu.
//  • Admin bypass : email admin (tenant ou fourni) ou profile.is_admin →
//    abonnement actif gratuit (provider 'admin', montant 0, 30/365 jours).
//  • Sinon : abonnement `pending` + passerelle selon le pays :
//      - pays SasPay → SasPay en FCFA (XOF côté API) ;
//      - Maroc → YouCan en MAD ; devise locale EUR → YouCan EUR ; sinon USD ;
//    puis bascule automatique sur l'autre passerelle si l'API échoue.
//  • URLs de retour : /studio-agence/?paiement=ok&sub=<id> et ?paiement=ko.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";
import { paysParCode, SITE_URL } from "../_shared/config.ts";
import { clePubliqueYoucan, tokeniserYoucan } from "../_shared/youcan.ts";
import { creerSessionCheckout } from "../_shared/saspay.ts";
import {
  ADMIN_EMAIL,
  dureeJoursAgence,
  echeanceAgence,
  estBillingAgence,
  reactiverAgentsAgence,
  type BillingAgence,
} from "../_shared/agence-subscriptions.ts";
import {
  deviseApiSaspay,
  tarifAlternatif,
  tarifPourPays,
  urlPaiementYoucanEmbarque,
  type DeviseTarif,
  type PlanTarif,
  type ProviderTarif,
  type Tarif,
} from "./tarifs.ts";

interface Corps {
  tenant_id?: string;
  email?: string;
  plan_code?: string;
  billing?: string;
  pays_code?: string;
  nom?: string;
  // NB : montant / amount / prix / devise / price ne sont volontairement pas lus.
}

interface TenantAgence {
  id: string;
  slug: string | null;
  nom_entreprise: string;
  email: string;
  telephone: string | null;
  pays: string;
  plan: string;
  statut: string;
  user_id: string | null;
}

interface ContextePaiement {
  plan: PlanTarif & { nom: string };
  billing: BillingAgence;
  pays: { code: string; route: string; devise: string };
  tenant: TenantAgence;
  email: string;
  nom: string;
  okUrl: string;
  koUrl: string;
}

interface ResultatPasserelle {
  checkoutUrl: string;
  paymentRef: string;
  provider: ProviderTarif;
  montant: number;
  devise: DeviseTarif;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function nettoyer(valeur: unknown, max: number): string {
  return String(valeur ?? "").trim().slice(0, max);
}

function emailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function slugifier(valeur: string): string {
  return valeur
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "client";
}

function messageErreur(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Crée un tenant minimal quand l'appel fournit seulement un email. */
async function creerTenant(
  db: SupabaseClient,
  options: { email: string; nom: string; paysCode: string; planCode: string },
): Promise<TenantAgence | null> {
  const local = options.email.split("@")[0] || "client";
  const nomEntreprise = (options.nom || `Client ${local}`).slice(0, 120);
  const base = slugifier(nomEntreprise);
  for (let essai = 0; essai < 4; essai++) {
    const slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    const { data, error } = await db
      .from("agence_tenants")
      .insert({
        slug,
        nom_entreprise: nomEntreprise,
        email: options.email,
        telephone: null,
        pays: options.paysCode,
        plan: options.planCode,
        statut: "essai",
      })
      .select("id,slug,nom_entreprise,email,telephone,pays,plan,statut,user_id")
      .single();
    if (!error && data) return data as TenantAgence;
    if (error && String(error.code) !== "23505") {
      console.error("agence-checkout : création du tenant impossible", error.message);
      return null;
    }
  }
  return null;
}

/** Lance la passerelle demandée et renvoie le lien de paiement + la référence. */
async function lancerPasserelle(
  tarif: Tarif,
  ctx: ContextePaiement,
  subId: string,
): Promise<ResultatPasserelle> {
  if (tarif.provider === "youcan") {
    const token = await tokeniserYoucan({
      montant: tarif.montant,
      devise: tarif.devise,
      orderId: subId,
      successUrl: ctx.okUrl,
      errorUrl: ctx.koUrl,
    });
    // Page embarquée youcanpay.html (yp.js) : la page hébergée /payment-form est
    // refusée par le compte YouCan actuel (success/error URL non configurées).
    // `retour` / `retour_ko` ramènent le client sur /studio-agence.
    return {
      checkoutUrl: urlPaiementYoucanEmbarque({
        base: SITE_URL,
        tokenId: token.tokenId,
        clePublique: clePubliqueYoucan(),
        orderId: subId,
        retour: ctx.okUrl,
        retourKo: ctx.koUrl,
      }),
      paymentRef: token.transactionId ?? token.tokenId,
      provider: "youcan",
      montant: tarif.montant,
      devise: tarif.devise,
    };
  }

  const session = await creerSessionCheckout({
    montant: tarif.montant,
    devise: deviseApiSaspay(tarif.devise),
    description: `Studio Agence — forfait ${ctx.plan.nom} (${
      ctx.billing === "annuel" ? "annuel" : "mensuel"
    }) — ${ctx.tenant.nom_entreprise}`,
    email: ctx.email,
    nom: ctx.nom,
    telephone: ctx.tenant.telephone ?? "",
    pays: ctx.pays.code,
    returnUrl: ctx.okUrl,
    metadata: {
      subscription_id: subId,
      kind: "agence_subscription",
      plan_code: ctx.plan.code,
      billing: ctx.billing,
      tenant_id: ctx.tenant.id,
    },
  });
  return {
    checkoutUrl: session.checkoutUrl,
    paymentRef: session.id,
    provider: "saspay",
    montant: tarif.montant,
    devise: tarif.devise,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  let subId: string | null = null;

  try {
    const corps = (await req.json().catch(() => null)) as Corps | null;
    if (!corps || typeof corps !== "object") return erreur("Corps JSON invalide.", 400);

    // ------------------------------------------------------------------
    //  1. VALIDATION (forfait actif, facturation, pays, email)
    // ------------------------------------------------------------------
    const planCode = nettoyer(corps.plan_code, 20).toLowerCase();
    if (!planCode) return erreur("Choisissez un forfait.", 400);

    const billingBrut = nettoyer(corps.billing, 10).toLowerCase();
    const billing: BillingAgence = billingBrut === "" ? "mensuel" : (billingBrut as BillingAgence);
    if (billingBrut !== "" && !estBillingAgence(billingBrut)) {
      return erreur("Facturation invalide (mensuel ou annuel).", 400);
    }

    const paysCode = nettoyer(corps.pays_code, 2).toUpperCase();
    const pays = paysParCode(paysCode);
    if (!pays) return erreur("Choisissez votre pays dans la liste.", 400);

    const emailFourni = nettoyer(corps.email, 160).toLowerCase();
    if (emailFourni && !emailValide(emailFourni)) {
      return erreur("Renseignez un email valide.", 400);
    }
    const nomFourni = nettoyer(corps.nom, 90);

    const db = adminClient();

    const { data: planBrut, error: erreurPlan } = await db
      .from("pricing_plans")
      .select("code,nom,prix_mad,prix_fcfa,prix_eur,prix_usd,remise_annuelle_pct,actif")
      .eq("code", planCode)
      .maybeSingle();
    if (erreurPlan) {
      console.error("agence-checkout : lecture forfait", erreurPlan.message);
      return erreur("Forfaits momentanément indisponibles.", 500);
    }
    const plan = planBrut as (PlanTarif & { nom: string; actif: boolean }) | null;
    if (!plan || plan.actif !== true) {
      return erreur("Ce forfait n'est pas disponible.", 400);
    }

    // ------------------------------------------------------------------
    //  2. TENANT : par tenant_id, sinon par email (créé si besoin)
    // ------------------------------------------------------------------
    const tenantIdBrut = nettoyer(corps.tenant_id, 40);
    let tenant: TenantAgence | null = null;
    if (tenantIdBrut) {
      if (!UUID.test(tenantIdBrut)) return erreur("Espace Studio Agence invalide.", 400);
      const { data, error } = await db
        .from("agence_tenants")
        .select("id,slug,nom_entreprise,email,telephone,pays,plan,statut,user_id")
        .eq("id", tenantIdBrut)
        .maybeSingle();
      if (error) {
        console.error("agence-checkout : lecture tenant", error.message);
        return erreur("Espace Studio Agence momentanément indisponible.", 500);
      }
      if (!data) return erreur("Espace Studio Agence introuvable.", 404);
      tenant = data as TenantAgence;
    } else {
      if (!emailValide(emailFourni)) return erreur("Renseignez un email valide.", 400);
      const { data: lignes, error } = await db
        .from("agence_tenants")
        .select("id,slug,nom_entreprise,email,telephone,pays,plan,statut,user_id")
        .ilike("email", emailFourni)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) {
        console.error("agence-checkout : recherche tenant", error.message);
        return erreur("Espace Studio Agence momentanément indisponible.", 500);
      }
      tenant = ((lignes ?? [])[0] as TenantAgence | undefined) ?? null;
      if (!tenant) {
        tenant = await creerTenant(db, {
          email: emailFourni,
          nom: nomFourni,
          paysCode: pays.code,
          planCode: plan.code,
        });
        if (!tenant) return erreur("Impossible de créer votre espace pour le moment.", 500);
      }
    }

    const email = emailFourni || String(tenant.email ?? "").trim().toLowerCase();
    if (!emailValide(email)) return erreur("Renseignez un email valide.", 400);
    const nomClient = nomFourni || tenant.nom_entreprise || "Client Studio Agence";

    // ------------------------------------------------------------------
    //  3. ADMIN BYPASS — l'email admin fourni dans le corps ne suffit JAMAIS.
    //     (a) le tenant résolu a l'email admin ET l'email fourni correspond
    //         (même email, ou email omis) ;
    //     (b) la requête porte un JWT Supabase valide dont profile.is_admin=true.
    // ------------------------------------------------------------------
    const tenantEmail = String(tenant.email ?? "").trim().toLowerCase();
    const emailFourniCorrespond = emailFourni === "" || emailFourni === ADMIN_EMAIL;
    let bypassAdmin = tenantEmail === ADMIN_EMAIL && emailFourniCorrespond;
    let adminViaJwt = false;
    if (!bypassAdmin) {
      try {
        const utilisateur = await utilisateurCourant(req);
        if (utilisateur) {
          const { data: profil } = await db
            .from("profiles")
            .select("is_admin")
            .eq("id", utilisateur.id)
            .maybeSingle();
          if (profil?.is_admin === true) {
            bypassAdmin = true;
            adminViaJwt = true;
          }
        }
      } catch (e) {
        console.error("agence-checkout : vérification JWT admin", messageErreur(e));
      }
    }

    const tarifPrincipal = tarifPourPays(plan, billing, {
      route: pays.route,
      code: pays.code,
      devise: pays.devise,
    });

    const maintenant = new Date();

    if (bypassAdmin) {
      const expiresAt = echeanceAgence(maintenant, billing).toISOString();
      const { data: sub, error } = await db
        .from("subscriptions")
        .insert({
          tenant_id: tenant.id,
          plan_id: plan.code,
          billing,
          montant: 0,
          devise: tarifPrincipal.devise,
          provider: "admin",
          status: "active",
          starts_at: maintenant.toISOString(),
          expires_at: expiresAt,
          paid_at: maintenant.toISOString(),
          payment_ref: "admin-bypass",
        })
        .select("id")
        .single();
      if (error || !sub) {
        console.error("agence-checkout : activation admin impossible", error?.message ?? "inconnu");
        return erreur("Activation administrateur momentanément impossible.", 500);
      }
      await db
        .from("agence_tenants")
        .update({ plan: plan.code, statut: "actif" })
        .eq("id", tenant.id);
      await reactiverAgentsAgence(db, tenant.id);
      console.log("agence-checkout : activation admin", JSON.stringify({
        subscription_id: sub.id,
        tenant_id: tenant.id,
        plan: plan.code,
        billing,
        expires_at: expiresAt,
        via_jwt: adminViaJwt,
      }));
      return json({
        success: true,
        admin: true,
        activated: true,
        subscription_id: String(sub.id),
        provider: "admin",
        montant: 0,
        devise: tarifPrincipal.devise,
        billing,
        plan_code: plan.code,
        duree_jours: dureeJoursAgence(billing),
        expires_at: expiresAt,
        checkout_url: null,
        message: "Accès administrateur activé gratuitement.",
      });
    }

    // ------------------------------------------------------------------
    //  4. ABONNEMENT EN ATTENTE + PASSERELLE (avec repli automatique)
    // ------------------------------------------------------------------
    const { data: abonnement, error: erreurAbonnement } = await db
      .from("subscriptions")
      .insert({
        tenant_id: tenant.id,
        plan_id: plan.code,
        billing,
        montant: tarifPrincipal.montant,
        devise: tarifPrincipal.devise,
        provider: tarifPrincipal.provider,
        status: "pending",
      })
      .select("id")
      .single();
    if (erreurAbonnement || !abonnement) {
      console.error("agence-checkout : création abonnement", erreurAbonnement?.message ?? "inconnu");
      return erreur("Impossible d'initialiser l'abonnement.", 500);
    }
    subId = String(abonnement.id);

    const okUrl = `${SITE_URL}/studio-agence/?paiement=ok&sub=${encodeURIComponent(subId)}`;
    const koUrl = `${SITE_URL}/studio-agence/?paiement=ko`;
    const ctx: ContextePaiement = {
      plan,
      billing,
      pays: { code: pays.code, route: pays.route, devise: pays.devise },
      tenant,
      email,
      nom: nomClient,
      okUrl,
      koUrl,
    };

    let tarifUtilise = tarifPrincipal;
    let resultat: ResultatPasserelle | null = null;
    let repli = false;

    try {
      resultat = await lancerPasserelle(tarifPrincipal, ctx, subId);
    } catch (e) {
      console.error("agence-checkout : échec passerelle principale", JSON.stringify({
        subscription_id: subId,
        provider: tarifPrincipal.provider,
        montant: tarifPrincipal.montant,
        devise: tarifPrincipal.devise,
        erreur: messageErreur(e),
      }));
    }

    if (!resultat) {
      const alternatif = tarifAlternatif(plan, billing, tarifPrincipal);
      console.log("agence-checkout : tentative de repli", JSON.stringify({
        subscription_id: subId,
        de: tarifPrincipal.provider,
        vers: alternatif.provider,
        montant: alternatif.montant,
        devise: alternatif.devise,
      }));
      try {
        resultat = await lancerPasserelle(alternatif, ctx, subId);
        tarifUtilise = alternatif;
        repli = true;
      } catch (e) {
        console.error("agence-checkout : échec passerelle de repli", JSON.stringify({
          subscription_id: subId,
          provider: alternatif.provider,
          montant: alternatif.montant,
          devise: alternatif.devise,
          erreur: messageErreur(e),
        }));
        await db
          .from("subscriptions")
          .update({ status: "failed" })
          .eq("id", subId)
          .eq("status", "pending");
        return json(
          {
            success: false,
            error: "Le paiement est momentanément indisponible. Réessayez dans quelques minutes.",
            subscription_id: subId,
            provider_initial: tarifPrincipal.provider,
            provider_repli: alternatif.provider,
          },
          502,
        );
      }
    }

    // La passerelle réellement utilisée (et son montant/devise) est enregistrée
    // AVANT de rediriger le client : le webhook comparera à ces valeurs.
    const { error: erreurMaj } = await db
      .from("subscriptions")
      .update({
        provider: tarifUtilise.provider,
        montant: tarifUtilise.montant,
        devise: tarifUtilise.devise,
        payment_ref: resultat.paymentRef,
      })
      .eq("id", subId)
      .eq("status", "pending");
    if (erreurMaj) {
      console.error("agence-checkout : enregistrement du paiement impossible", erreurMaj.message);
      return json(
        {
          success: false,
          error: "Paiement initié mais enregistrement impossible. Contactez le support.",
          subscription_id: subId,
        },
        500,
      );
    }

    console.log("agence-checkout : paiement initié", JSON.stringify({
      subscription_id: subId,
      plan: plan.code,
      billing,
      provider: resultat.provider,
      montant: resultat.montant,
      devise: resultat.devise,
      repli,
    }));

    return json({
      success: true,
      provider: resultat.provider,
      montant: resultat.montant,
      devise: resultat.devise,
      subscription_id: subId,
      billing,
      plan_code: plan.code,
      checkout_url: resultat.checkoutUrl,
      fallback: repli,
      message: repli
        ? "Paiement redirigé vers la passerelle de secours."
        : "Redirection vers la page de paiement.",
    });
  } catch (e) {
    console.error("agence-checkout :", e);
    if (subId) {
      try {
        await adminClient()
          .from("subscriptions")
          .update({ status: "failed" })
          .eq("id", subId)
          .eq("status", "pending");
      } catch (e2) {
        console.error("agence-checkout : marquage échec", e2);
      }
    }
    return json(
      {
        success: false,
        error: "Le paiement est momentanément indisponible. Réessayez dans quelques minutes.",
        subscription_id: subId,
      },
      500,
    );
  }
});

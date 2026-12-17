// ============================================================================
//  admin-stats — statistiques consolidées de TOUTE la plateforme e-booklive.
//
//  Réservé aux administrateurs :
//    • JWT Supabase valide (utilisateurCourant) ;
//    • profils.is_admin === true OU email === ADMIN_EMAIL.
//  Retourne 401 sans JWT valide, 403 si l'utilisateur n'est pas admin.
//
//  Agrégation en JS (service_role, lecture seule) avec pagination plafonnée.
//  Les tables absentes (waitlist_meta, subscriptions, …) sont ignorées et
//  remplacées par 0 : la fonction ne plante jamais pour une table manquante.
//
//  Règles de calcul (détaillées dans `meta.regles`) :
//    • book_orders est le détail 1:1 de `orders` (order_id) → aucun doublon.
//    • `transactions` (journal des paiements) n'est pas additionné → pas de
//      double comptage avec `orders` / abonnements.
//    • CA = montants réellement encaissés : commandes PAYE/LIVRE hors
//      démonstrations gratuites (provider=admin) + abonnements actifs/payés.
//    • `revenu_total_mad_estime` = conversion indicative des CA par devise
//      en MAD (taux identiques à _shared/countries.ts).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";

const ADMIN_EMAIL = "fadimatatoure351@gmail.com";
const TZ = "Africa/Casablanca";
const TAILLE_PAGE = 1000;
const LIMITE_LIGNES = 5000;
const JOUR_MS = 86_400_000;
const ORDRE_DEVISES = ["XOF", "MAD", "EUR", "USD"];
const ORDRE_PROVIDERS = ["saspay", "youcan", "paddle", "admin", "autres"];

type Ligne = Record<string, any>;
type ClientAdmin = ReturnType<typeof adminClient>;

// Taux « 1 XOF = X devise » (miroir de _shared/countries.ts).
const TAUX_XOF: Record<string, number> = {
  XOF: 1,
  XAF: 1,
  EUR: 0.00152449,
  USD: 0.00165,
  GBP: 0.00129,
  CHF: 0.00145,
  CAD: 0.00226,
  MAD: 0.0164,
};
const MAD_PAR_XOF = TAUX_XOF.MAD;

const PAYS_LIBELLES: Record<string, string> = {
  MA: "Maroc",
  ML: "Mali",
  SN: "Sénégal",
  CI: "Côte d'Ivoire",
  BF: "Burkina Faso",
  TG: "Togo",
  BJ: "Bénin",
  NE: "Niger",
  GN: "Guinée",
  CM: "Cameroun",
  GA: "Gabon",
  CD: "RD Congo",
  MG: "Madagascar",
  DZ: "Algérie",
  TN: "Tunisie",
  EG: "Égypte",
  FR: "France",
  BE: "Belgique",
  CA: "Canada",
  US: "États-Unis",
};

// ---------------------------------------------------------------------------
//  Petits utilitaires
// ---------------------------------------------------------------------------

const texte = (v: any): string => (v === null || v === undefined ? "" : String(v).trim());
const minuscule = (v: any): string => texte(v).toLowerCase();
const nombre = (v: any): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = parseFloat(texte(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const arrondi = (n: number, dec = 2): number => {
  if (!Number.isFinite(n)) return 0;
  const p = Math.pow(10, dec);
  return Math.round((n + Number.EPSILON) * p) / p;
};
const normaliserEmail = (v: any): string => {
  const e = minuscule(v);
  return e.includes("@") ? e : "";
};
const normaliserDevise = (v: any): string => {
  const d = texte(v).toUpperCase().replace("FCFA", "XOF");
  return d || "XOF";
};
const enMad = (montant: number, devise: string): number => {
  const taux = TAUX_XOF[devise];
  if (!taux || !Number.isFinite(montant)) return 0;
  return (montant / taux) * MAD_PAR_XOF;
};
const horodatage = (v: any): number => {
  const s = texte(v);
  if (!s) return 0;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
};
const libellePays = (code: any, label?: any): string => {
  const l = texte(label);
  if (l) return l;
  const c = texte(code).toUpperCase();
  return PAYS_LIBELLES[c] || c || "Inconnu";
};
const normaliserProvider = (v: any): string => {
  const p = minuscule(v);
  return ORDRE_PROVIDERS.includes(p) ? p : "autres";
};
const estPayeeOrder = (statut: any): boolean =>
  ["PAYE", "LIVRE", "PAID"].includes(texte(statut).toUpperCase());
const estStatutAbonnementActif = (statut: any): boolean =>
  ["ACTIF", "ACTIVE", "PAYE", "PAID", "TRIALING", "SUCCEEDED", "SUCCESS"].includes(
    texte(statut).toUpperCase(),
  );
const estStatutEssai = (statut: any): boolean =>
  ["ESSAI", "TRIAL", "TRIALING"].includes(texte(statut).toUpperCase());

const cleJour = (ts: number): string => {
  try {
    const parties = new Intl.DateTimeFormat("fr-FR", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(ts));
    const val = (type: string) => parties.find((p) => p.type === type)?.value ?? "";
    return `${val("year")}-${val("month")}-${val("day")}`;
  } catch (_e) {
    return new Date(ts).toISOString().slice(0, 10);
  }
};

const libelleJour = (ts: number): string => {
  try {
    // Format court pour l'axe du graphique : « jeu. 17 ».
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: TZ,
      weekday: "short",
      day: "numeric",
    }).format(new Date(ts));
  } catch (_e) {
    return cleJour(ts);
  }
};

// ---------------------------------------------------------------------------
//  Lecture paginée + fallbacks
// ---------------------------------------------------------------------------

/** Lit jusqu'à `max` lignes (pagination PostgREST). `null` si la table est absente. */
async function chargerTout(
  admin: ClientAdmin,
  table: string,
  max = LIMITE_LIGNES,
  colonnes = "*",
): Promise<Ligne[] | null> {
  const lignes: Ligne[] = [];
  try {
    for (let debut = 0; debut < max; debut += TAILLE_PAGE) {
      const fin = Math.min(debut + TAILLE_PAGE - 1, max - 1);
      let reponse = await admin
        .from(table)
        .select(colonnes)
        .order("created_at", { ascending: false })
        .range(debut, fin);
      if (reponse.error) {
        // Table sans colonne created_at (ex. waitlist_meta) : lecture sans tri.
        reponse = await admin.from(table).select(colonnes).range(debut, fin);
      }
      if (reponse.error) {
        return lignes.length > 0 ? lignes : null;
      }
      const lot = (reponse.data ?? []) as Ligne[];
      lignes.push(...lot);
      if (lot.length < fin - debut + 1) break;
    }
    return lignes;
  } catch (_e) {
    return lignes.length > 0 ? lignes : null;
  }
}

interface Famille {
  lignes: Ligne[];
  lues: { table: string; lignes: number }[];
  absentes: string[];
}

/**
 * Charge plusieurs tables candidates (ex. studio_subscriptions puis
 * legacy_studio_subscriptions) et déduplique par id. Permet de survivre aux
 * renommages legacy_* sans compter deux fois une même ligne.
 */
async function chargerFamille(
  admin: ClientAdmin,
  tables: string[],
  max = LIMITE_LIGNES,
): Promise<Famille> {
  const vues = new Map<string, Ligne>();
  const lues: { table: string; lignes: number }[] = [];
  const absentes: string[] = [];
  for (const table of tables) {
    const lignes = await chargerTout(admin, table, max);
    if (lignes === null) {
      absentes.push(table);
      continue;
    }
    lues.push({ table, lignes: lignes.length });
    for (const l of lignes) {
      const cle = texte(l.id) || `${texte(l.user_id)}|${texte(l.created_at)}|${texte(l.email)}`;
      if (!vues.has(cle)) vues.set(cle, l);
    }
  }
  return { lignes: [...vues.values()], lues, absentes };
}

/** Comptage exact côté PostgREST (head). `null` si la table est absente. */
async function compter(admin: ClientAdmin, table: string): Promise<number | null> {
  try {
    const { count, error } = await admin
      .from(table)
      .select("*", { count: "exact", head: true });
    if (error) return null;
    return typeof count === "number" ? count : null;
  } catch (_e) {
    return null;
  }
}

// ---------------------------------------------------------------------------
//  Calculs
// ---------------------------------------------------------------------------

interface Categorie {
  cle: string;
  famille: string;
  produit: string;
  ordre: number;
  nombre: number;
  nombre_payes: number;
  ca_par_devise: Record<string, number>;
  ca_mad_estime: number;
  ca_fcfa_reference: number;
}

interface Achat {
  date: string;
  ts: number;
  email: string;
  produit: string;
  famille: string;
  montant: number;
  devise: string;
  montant_fcfa_reference: number;
  pays: string;
  provider: string;
  statut: string;
  source: string;
  paye: boolean;
  demo_admin: boolean;
  ca_mad: number;
}

function videDevises(): Record<string, number> {
  return { XOF: 0, MAD: 0, EUR: 0, USD: 0 };
}

function ajouterDevise(carte: Record<string, number>, devise: string, montant: number): void {
  if (!Number.isFinite(montant) || montant === 0) return;
  carte[devise] = arrondi((carte[devise] ?? 0) + montant, 2);
}

function finaliserDevises(carte: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of ORDRE_DEVISES) out[d] = arrondi(carte[d] ?? 0, 2);
  for (const [d, v] of Object.entries(carte)) {
    if (!(d in out) && v !== 0) out[d] = arrondi(v, 2);
  }
  return out;
}

function estExpire(row: Ligne, maintenant: number): boolean {
  const fin = horodatage(
    row.expires_at ?? row.expire_at ?? row.current_period_end ?? row.ends_at ?? row.finished_at,
  );
  return fin > 0 && fin <= maintenant;
}

// ===========================================================================
//  Handler
// ===========================================================================

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET" && req.method !== "POST") {
    return erreur("Méthode non autorisée.", 405);
  }

  try {
    // ----- 1. Authentification + contrôle admin ---------------------------
    const utilisateur = await utilisateurCourant(req);
    if (!utilisateur) {
      return erreur("Authentification requise.", 401);
    }

    const admin = adminClient();
    let estAdmin = !!utilisateur.email &&
      utilisateur.email.toLowerCase() === ADMIN_EMAIL;
    if (!estAdmin) {
      try {
        const { data } = await admin
          .from("profiles")
          .select("is_admin")
          .eq("id", utilisateur.id)
          .maybeSingle();
        if (data?.is_admin === true) estAdmin = true;
      } catch (_e) {
        // Profil inaccessible : on s'en tient à la liste d'e-mails.
      }
    }
    if (!estAdmin) {
      return erreur("Accès réservé à l'administrateur.", 403);
    }

    // ----- 2. Chargement des données --------------------------------------
    const maintenant = Date.now();
    const maintenantIso = new Date(maintenant).toISOString();
    const debut7j = maintenant - 7 * JOUR_MS;

    const absentes: string[] = [];
    const lues: Record<string, number> = {};
    const replis: Record<string, string> = {};

    const chargerSimple = async (table: string): Promise<Ligne[]> => {
      const lignes = await chargerTout(admin, table);
      if (lignes === null) {
        absentes.push(table);
        return [];
      }
      lues[table] = lignes.length;
      return lignes;
    };

    const compterOuZero = async (table: string): Promise<number> => {
      const n = await compter(admin, table);
      if (n === null) {
        absentes.push(table);
        return 0;
      }
      lues[table] = n;
      return n;
    };

    const orders = await chargerSimple("orders");
    const bookOrders = await chargerSimple("book_orders");
    const agenceSubs = await chargerSimple("agence_subscriptions");
    const agenceTenants = await chargerSimple("agence_tenants");
    const agenceLeads = await chargerSimple("agence_leads");
    const welcomeEmails = await chargerSimple("welcome_emails");
    const waitlist = await chargerSimple("waitlist_meta");
    const subscriptionsGeneriques = await chargerSimple("subscriptions");

    const studioFamille = await chargerFamille(admin, [
      "studio_subscriptions",
      "legacy_studio_subscriptions",
    ]);
    const studioSubs = studioFamille.lignes;
    if (studioFamille.lues.length > 0) {
      for (const l of studioFamille.lues) lues[l.table] = l.lignes;
      replis["studio_abonnements"] = studioFamille.lues.map((l) => l.table).join(" + ");
    } else {
      absentes.push("studio_subscriptions / legacy_studio_subscriptions");
    }

    const liveFamille = await chargerFamille(admin, [
      "live_subscriptions",
      "legacy_live_subscriptions",
    ]);
    const liveSubs = liveFamille.lignes;
    if (liveFamille.lues.length > 0) {
      for (const l of liveFamille.lues) lues[l.table] = l.lignes;
      replis["essais_studio_live"] = liveFamille.lues.map((l) => l.table).join(" + ");
    }

    const trialsFamille = await chargerFamille(admin, [
      "studio_trials",
      "legacy_studio_trials",
    ]);
    const studioTrials = trialsFamille.lignes;
    if (trialsFamille.lues.length > 0) {
      for (const l of trialsFamille.lues) lues[l.table] = l.lignes;
      replis["essais_studio"] = trialsFamille.lues.map((l) => l.table).join(" + ");
    }

    const nbProfiles = await compterOuZero("profiles");
    const nbConversationsAgence = await compterOuZero("agence_conversations");
    const nbMessagesAgence = await compterOuZero("agence_messages");
    const nbMessagesSite = await compterOuZero("site_assistant_messages");
    let nbConversationsSite = 0;
    {
      // Conversations distinctes de l'assistant du site (plafonné, indicatif).
      const lignes = await chargerTout(
        admin,
        "site_assistant_messages",
        LIMITE_LIGNES,
        "conversation_id, created_at",
      );
      if (lignes) {
        nbConversationsSite = new Set(
          lignes.map((l) => texte(l.conversation_id)).filter(Boolean),
        ).size;
      }
    }

    // ----- 3. Agrégation --------------------------------------------------
    const achats: Achat[] = [];
    const emailsAcheteurs = new Set<string>();
    const premierAchat = new Map<string, number>();

    const noterAcheteur = (emailBrut: any, ts: number): string => {
      const email = normaliserEmail(emailBrut);
      if (!email) return "";
      emailsAcheteurs.add(email);
      if (ts > 0) {
        const ancien = premierAchat.get(email);
        if (ancien === undefined || ts < ancien) premierAchat.set(email, ts);
      }
      return email;
    };

    // --- Catégories produit ---
    const categories = new Map<string, Categorie>();
    const declarer = (
      cle: string,
      famille: string,
      produit: string,
      ordre: number,
    ): Categorie => {
      let c = categories.get(cle);
      if (!c) {
        c = {
          cle,
          famille,
          produit,
          ordre,
          nombre: 0,
          nombre_payes: 0,
          ca_par_devise: {},
          ca_mad_estime: 0,
          ca_fcfa_reference: 0,
        };
        categories.set(cle, c);
      }
      return c;
    };
    declarer("kit:pack", "Kits", "Kit Pack Complet", 10);
    declarer("kit:livre", "Kits", "Kit Livre Stratégique", 20);
    declarer("kit:prompt", "Kits", "Kit Prompts IA", 30);
    declarer("kit:sheet", "Kits", "Kit Sheet Automatisé", 40);
    declarer("kit:site", "Kits", "Kit Site Vitrine", 50);
    declarer("ebooks", "Ebooks", "Ebooks (Maroc / Afrique)", 60);
    declarer("cv", "CV", "CV Africa", 70);
    declarer("studio:agence", "Studio Agence", "Abonnements Studio Agence", 80);
    declarer("studio:live", "Studio Live (archivé)", "Abonnements Studio Live", 90);

    const KITS: Record<string, { cle: string; produit: string; ordre: number }> = {
      pack: { cle: "kit:pack", produit: "Kit Pack Complet", ordre: 10 },
      livre: { cle: "kit:livre", produit: "Kit Livre Stratégique", ordre: 20 },
      prompt: { cle: "kit:prompt", produit: "Kit Prompts IA", ordre: 30 },
      prompts: { cle: "kit:prompt", produit: "Kit Prompts IA", ordre: 30 },
      sheet: { cle: "kit:sheet", produit: "Kit Sheet Automatisé", ordre: 40 },
      site: { cle: "kit:site", produit: "Kit Site Vitrine", ordre: 50 },
    };
    const definirCategorie = (typeBrut: any): Categorie => {
      const type = minuscule(typeBrut);
      if (type.startsWith("ebook")) {
        return declarer("ebooks", "Ebooks", "Ebooks (Maroc / Afrique)", 60);
      }
      if (type.startsWith("cv")) {
        return declarer("cv", "CV", "CV Africa", 70);
      }
      const kit = KITS[type];
      if (kit) return declarer(kit.cle, "Kits", kit.produit, kit.ordre);
      return declarer(
        `kit:${type || "autre"}`,
        "Kits",
        type ? `Kit ${type}` : "Kit (autre)",
        55,
      );
    };

    // --- Commandes kits / livres (orders) ---
    // book_orders est le détail 1:1 de orders : on s'en sert pour enrichir,
    // jamais pour recompter une vente.
    const bookParOrder = new Map<string, Ligne>();
    for (const b of bookOrders) {
      const oid = texte(b.order_id);
      if (oid) bookParOrder.set(oid, b);
    }

    for (const o of orders) {
      const type = minuscule(o.produit_type);
      const cat = definirCategorie(type);
      const date = texte(o.created_at) || texte(o.paid_at) || maintenantIso;
      const ts = horodatage(date) || horodatage(o.paid_at) || maintenant;
      const email = noterAcheteur(o.email, ts);
      const adminDemo = minuscule(o.provider) === "admin";
      const paye = estPayeeOrder(o.statut);
      const devise = normaliserDevise(o.devise_locale || o.devise || "XOF");
      let montant = nombre(o.montant_local);
      if (!adminDemo && montant <= 0 && devise === "XOF") {
        // Commandes historiques SasPay sans montant_local : le FCFA est la
        // devise réellement facturée. Les démos admin restent à 0.
        montant = nombre(o.montant_fcfa);
      }
      montant = arrondi(montant, 2);
      const referenceFcfa = nombre(o.montant_fcfa);

      cat.nombre += 1;
      if (paye) cat.nombre_payes += 1;
      if (paye && !adminDemo) {
        ajouterDevise(cat.ca_par_devise, devise, montant);
        cat.ca_mad_estime = arrondi(cat.ca_mad_estime + enMad(montant, devise), 2);
        cat.ca_fcfa_reference += referenceFcfa;
      }

      achats.push({
        date,
        ts,
        email,
        produit: cat.produit,
        famille: cat.famille,
        montant,
        devise,
        montant_fcfa_reference: referenceFcfa,
        pays: libellePays(o.pays_code, o.pays_label),
        provider: normaliserProvider(o.provider),
        statut: texte(o.statut) || "INCONNU",
        source: "orders",
        paye,
        demo_admin: adminDemo,
        ca_mad: paye && !adminDemo ? arrondi(enMad(montant, devise), 2) : 0,
      });
    }

    // Sécurité : un éventuel book_order orphelin (order absente) serait compté.
    {
      const idsOrders = new Set(orders.map((o) => texte(o.id)));
      for (const b of bookOrders) {
        if (idsOrders.has(texte(b.order_id))) continue;
        const offre = minuscule(b.offre);
        const cat = definirCategorie(offre);
        const date = texte(b.created_at) || maintenantIso;
        const ts = horodatage(date) || maintenant;
        const email = noterAcheteur(b.email, ts);
        const paye = estPayeeOrder(b.statut);
        const devise = normaliserDevise(b.devise || "XOF");
        const montant = arrondi(nombre(b.montant_local) || nombre(b.montant_fcfa), 2);
        const referenceFcfa = nombre(b.montant_fcfa);
        cat.nombre += 1;
        if (paye) cat.nombre_payes += 1;
        if (paye) {
          ajouterDevise(cat.ca_par_devise, devise, montant);
          cat.ca_mad_estime = arrondi(cat.ca_mad_estime + enMad(montant, devise), 2);
          cat.ca_fcfa_reference += referenceFcfa;
        }
        achats.push({
          date,
          ts,
          email,
          produit: cat.produit,
          famille: cat.famille,
          montant,
          devise,
          montant_fcfa_reference: referenceFcfa,
          pays: libellePays(b.pays_code, b.pays_label),
          provider: "autres",
          statut: texte(b.statut) || "INCONNU",
          source: "book_orders",
          paye,
          demo_admin: false,
          ca_mad: paye ? arrondi(enMad(montant, devise), 2) : 0,
        });
      }
    }

    // --- Abonnements Studio Live (archivés) ---
    const studioCategories = declarer(
      "studio:live",
      "Studio Live (archivé)",
      "Abonnements Studio Live",
      90,
    );
    for (const s of studioSubs) {
      const date = texte(s.created_at) || maintenantIso;
      const ts = horodatage(date) || maintenant;
      const email = noterAcheteur(s.email, ts);
      const statut = texte(s.status) || texte(s.statut) || "INCONNU";
      const paye = estStatutAbonnementActif(statut) && !estStatutEssai(statut);
      const devise = normaliserDevise(s.devise || "USD");
      const montant = arrondi(
        nombre(s.montant_local ?? s.montant ?? s.amount ?? s.montant_usd),
        2,
      );
      const referenceFcfa = arrondi(montant / (TAUX_XOF[devise] || 1), 0);
      studioCategories.nombre += 1;
      if (paye) studioCategories.nombre_payes += 1;
      if (paye) {
        ajouterDevise(studioCategories.ca_par_devise, devise, montant);
        studioCategories.ca_mad_estime = arrondi(
          studioCategories.ca_mad_estime + enMad(montant, devise),
          2,
        );
        studioCategories.ca_fcfa_reference += referenceFcfa;
      }
      achats.push({
        date,
        ts,
        email,
        produit: "Studio Live — abonnement",
        famille: "Studio Live (archivé)",
        montant,
        devise,
        montant_fcfa_reference: referenceFcfa,
        pays: libellePays(s.pays_code, s.pays_label),
        provider: normaliserProvider(s.provider),
        statut,
        source: "studio_abonnements",
        paye,
        demo_admin: false,
        ca_mad: paye ? arrondi(enMad(montant, devise), 2) : 0,
      });
    }

    // --- Abonnements Studio Agence ---
    const tenantsParId = new Map<string, Ligne>();
    for (const t of agenceTenants) tenantsParId.set(texte(t.id), t);
    const agenceCategories = declarer(
      "studio:agence",
      "Studio Agence",
      "Abonnements Studio Agence",
      80,
    );
    for (const s of agenceSubs) {
      const tenant = tenantsParId.get(texte(s.tenant_id));
      const date = texte(s.created_at) || maintenantIso;
      const ts = horodatage(date) || maintenant;
      const email = noterAcheteur(s.email || tenant?.email, ts);
      const statut = texte(s.statut) || "inconnu";
      const paye = estStatutAbonnementActif(statut) || statut.toLowerCase() === "actif";
      const demo = false;
      const devise = normaliserDevise(s.devise || "MAD");
      const montant = arrondi(nombre(s.montant), 2);
      const plan = texte(s.plan) || texte(tenant?.plan) || "essentiel";
      const referenceFcfa = arrondi(montant / (TAUX_XOF[devise] || 1), 0);
      agenceCategories.nombre += 1;
      if (paye) agenceCategories.nombre_payes += 1;
      if (paye) {
        ajouterDevise(agenceCategories.ca_par_devise, devise, montant);
        agenceCategories.ca_mad_estime = arrondi(
          agenceCategories.ca_mad_estime + enMad(montant, devise),
          2,
        );
        agenceCategories.ca_fcfa_reference += referenceFcfa;
      }
      achats.push({
        date,
        ts,
        email,
        produit: `Studio Agence — ${plan}`,
        famille: "Studio Agence",
        montant,
        devise,
        montant_fcfa_reference: referenceFcfa,
        pays: libellePays(tenant?.pays, tenant?.pays_label),
        provider: normaliserProvider(s.provider || "onboarding"),
        statut,
        source: "agence_abonnements",
        paye,
        demo_admin: demo,
        ca_mad: paye ? arrondi(enMad(montant, devise), 2) : 0,
      });
    }

    // --- Table unifiée `subscriptions` (nouveau schéma Studio Agence) --------
    // Colonnes réelles : id, tenant_id, plan_id, billing, montant, devise,
    // provider, status, starts_at, expires_at, payment_ref, paid_at, created_at.
    // On traduit plan_id via pricing_plans et tenant_id via agence_tenants.
    // Une ligne déjà comptée dans agence_subscriptions (même payment_ref) est
    // ignorée pour éviter tout doublon.
    const plansParId = new Map<string, Ligne>();
    {
      const plans = await chargerTout(admin, "pricing_plans");
      if (plans) {
        lues["pricing_plans"] = plans.length;
        for (const p of plans) plansParId.set(texte(p.id), p);
      }
    }
    const refsAgence = new Set<string>();
    for (const s of agenceSubs) {
      const ref = texte(s.payment_ref);
      if (ref) refsAgence.add(ref);
    }
    const generiquesRetenus = subscriptionsGeneriques.filter((s) => {
      const ref = texte(s.payment_ref);
      return !(ref && refsAgence.has(ref));
    });
    const planGenerique = (s: Ligne): string => {
      const planRow = plansParId.get(texte(s.plan_id));
      return texte(s.plan ?? s.plan_code ?? s.offre ?? planRow?.code ?? planRow?.nom) ||
        "standard";
    };
    for (const s of generiquesRetenus) {
      const tenant = tenantsParId.get(texte(s.tenant_id));
      const date = texte(s.created_at) || maintenantIso;
      const ts = horodatage(date) || maintenant;
      const email = noterAcheteur(
        s.email ?? s.user_email ?? s.customer_email ?? tenant?.email,
        ts,
      );
      const statut = texte(s.statut ?? s.status) || "inconnu";
      const paye = estStatutAbonnementActif(statut);
      const devise = normaliserDevise(s.devise ?? s.currency ?? "MAD");
      const montant = arrondi(
        nombre(s.montant ?? s.amount ?? s.amount_paid ?? s.price ?? s.total),
        2,
      );
      const plan = planGenerique(s);
      const referenceFcfa = arrondi(montant / (TAUX_XOF[devise] || 1), 0);
      achats.push({
        date,
        ts,
        email,
        produit: `Abonnement — ${plan}`,
        famille: "Abonnements (générique)",
        montant,
        devise,
        montant_fcfa_reference: referenceFcfa,
        pays: libellePays(
          s.pays_code ?? s.pays ?? tenant?.pays,
          s.pays_label ?? tenant?.pays_label,
        ),
        provider: normaliserProvider(s.provider),
        statut,
        source: "subscriptions",
        paye,
        demo_admin: false,
        ca_mad: paye ? arrondi(enMad(montant, devise), 2) : 0,
      });
    }

    // ----- 4. KPIs ---------------------------------------------------------
    const caParDevise = videDevises();
    let caMadEstime = 0;
    let caReferenceFcfa = 0;
    let commandesPayees = 0;
    let commandes7j = 0;
    let commandesPayees7j = 0;
    let ca7jMadEstime = 0;

    for (const a of achats) {
      if (a.paye) {
        commandesPayees += 1;
        if (!a.demo_admin) {
          // Les démonstrations gratuites (provider=admin) sont comptées
          // comme commandes payées/livrées mais n'entrent ni dans le CA
          // ni dans la valeur de référence FCFA.
          ajouterDevise(caParDevise, a.devise, a.montant);
          caMadEstime += enMad(a.montant, a.devise);
          caReferenceFcfa += a.montant_fcfa_reference;
        }
      }
      if (a.ts >= debut7j) {
        commandes7j += 1;
        if (a.paye) {
          commandesPayees7j += 1;
          ca7jMadEstime += a.ca_mad;
        }
      }
    }
    const caFinal = finaliserDevises(caParDevise);
    const caMadArrondi = arrondi(caMadEstime, 2);
    const ca7jArrondi = arrondi(ca7jMadEstime, 2);

    let nouveaux7j = 0;
    for (const [, premier] of premierAchat) {
      if (premier >= debut7j) nouveaux7j += 1;
    }

    // --- Abonnements : compteurs par statut / plan ---
    const STATUTS_AGENCE = ["essai", "en_attente", "actif", "suspendu", "annule"];
    const agenceParStatut: Record<string, number> = {};
    for (const s of STATUTS_AGENCE) agenceParStatut[s] = 0;
    const agenceParPlan: Record<string, number> = {};
    let agenceActifs = 0;
    let agenceEssais = 0;
    let agenceEssaisActifs = 0;
    for (const s of agenceSubs) {
      const statut = minuscule(s.statut) || "inconnu";
      agenceParStatut[statut] = (agenceParStatut[statut] ?? 0) + 1;
      const plan = texte(s.plan) || texte(tenantsParId.get(texte(s.tenant_id))?.plan) || "essentiel";
      agenceParPlan[plan] = (agenceParPlan[plan] ?? 0) + 1;
      if (statut === "actif" && !estExpire(s, maintenant)) agenceActifs += 1;
      if (statut === "essai") {
        agenceEssais += 1;
        if (!estExpire(s, maintenant)) agenceEssaisActifs += 1;
      }
    }

    const STATUTS_STUDIO = ["EN_ATTENTE", "PAYE", "ACTIF", "EXPIRE", "ECHEC"];
    const studioParStatut: Record<string, number> = {};
    for (const s of STATUTS_STUDIO) studioParStatut[s] = 0;
    let studioActifs = 0;
    for (const s of studioSubs) {
      const statut = texte(s.status || s.statut).toUpperCase() || "INCONNU";
      studioParStatut[statut] = (studioParStatut[statut] ?? 0) + 1;
      if (
        estStatutAbonnementActif(statut) &&
        !estStatutEssai(statut) &&
        !estExpire(s, maintenant)
      ) {
        studioActifs += 1;
      }
    }
    const studioParPlan: Record<string, number> = {};
    if (studioSubs.length > 0) studioParPlan["studio_live_30j"] = studioSubs.length;

    const generiqueParStatut: Record<string, number> = {};
    const generiqueParPlan: Record<string, number> = {};
    let generiquesActifs = 0;
    let generiquesEssais = 0;
    let generiquesEssaisActifs = 0;
    for (const s of generiquesRetenus) {
      const statut = minuscule(s.statut ?? s.status) || "inconnu";
      generiqueParStatut[statut] = (generiqueParStatut[statut] ?? 0) + 1;
      const plan = planGenerique(s);
      generiqueParPlan[plan] = (generiqueParPlan[plan] ?? 0) + 1;
      const actif = estStatutAbonnementActif(statut);
      if (actif && !estStatutEssai(statut) && !estExpire(s, maintenant)) {
        generiquesActifs += 1;
      }
      if (estStatutEssai(statut)) {
        generiquesEssais += 1;
        if (!estExpire(s, maintenant)) generiquesEssaisActifs += 1;
      }
    }

    // --- Essais gratuits ---
    let essaisLive = 0;
    let essaisLiveActifs = 0;
    for (const l of liveSubs) {
      const fin = horodatage(l.trial_ends_at ?? l.ends_at ?? l.expires_at);
      essaisLive += 1;
      if (fin > maintenant) essaisLiveActifs += 1;
    }
    let essaisStudio = 0;
    let essaisStudioActifs = 0;
    for (const t of studioTrials) {
      const fin = horodatage(t.ends_at ?? t.expires_at);
      essaisStudio += 1;
      if (fin > maintenant) essaisStudioActifs += 1;
    }
    const essaisTotal = essaisLive + essaisStudio + agenceEssais + generiquesEssais;
    const essaisActifsTotal = essaisLiveActifs + essaisStudioActifs +
      agenceEssaisActifs + generiquesEssaisActifs;

    const abonnesActifs = agenceActifs + studioActifs + generiquesActifs;

    // ----- 5. par_produit / par_pays / par_provider -----------------------
    const parProduit = [...categories.values()]
      .map((c) => ({
        cle: c.cle,
        categorie: c.famille,
        famille: c.famille,
        produit: c.produit,
        nombre: c.nombre,
        nombre_payes: c.nombre_payes,
        ca_par_devise: finaliserDevises(c.ca_par_devise),
        ca_mad_estime: arrondi(c.ca_mad_estime, 2),
        ca_fcfa_reference: arrondi(c.ca_fcfa_reference, 0),
      }))
      .sort((a, b) => {
        if (b.ca_mad_estime !== a.ca_mad_estime) return b.ca_mad_estime - a.ca_mad_estime;
        if (b.nombre !== a.nombre) return b.nombre - a.nombre;
        return a.cle.localeCompare(b.cle);
      });

    // par_pays : tous les achats (commandes + abonnements).
    const paysMap = new Map<
      string,
      {
        pays: string;
        nombre: number;
        commandes_payees: number;
        acheteurs: Set<string>;
        ca_mad_estime: number;
        ca_par_devise: Record<string, number>;
      }
    >();
    for (const a of achats) {
      const cle = a.pays || "Inconnu";
      let p = paysMap.get(cle);
      if (!p) {
        p = {
          pays: cle,
          nombre: 0,
          commandes_payees: 0,
          acheteurs: new Set<string>(),
          ca_mad_estime: 0,
          ca_par_devise: {},
        };
        paysMap.set(cle, p);
      }
      p.nombre += 1;
      if (a.email) p.acheteurs.add(a.email);
      if (a.paye) {
        p.commandes_payees += 1;
        p.ca_mad_estime = arrondi(p.ca_mad_estime + enMad(a.montant, a.devise), 2);
        ajouterDevise(p.ca_par_devise, a.devise, a.montant);
      }
    }
    const parPays = [...paysMap.values()]
      .map((p) => ({
        pays: p.pays,
        nombre: p.nombre,
        acheteurs: p.acheteurs.size,
        commandes_payees: p.commandes_payees,
        ca_mad_estime: arrondi(p.ca_mad_estime, 2),
        ca_par_devise: finaliserDevises(p.ca_par_devise),
      }))
      .sort((a, b) => {
        if (b.nombre !== a.nombre) return b.nombre - a.nombre;
        if (b.ca_mad_estime !== a.ca_mad_estime) return b.ca_mad_estime - a.ca_mad_estime;
        return a.pays.localeCompare(b.pays);
      })
      .slice(0, 10);

    // par_provider : saspay, youcan, paddle, admin, autres.
    const providerMap = new Map<
      string,
      {
        provider: string;
        nombre: number;
        commandes_payees: number;
        ca_mad_estime: number;
        ca_par_devise: Record<string, number>;
      }
    >();
    for (const p of ORDRE_PROVIDERS) {
      providerMap.set(p, {
        provider: p,
        nombre: 0,
        commandes_payees: 0,
        ca_mad_estime: 0,
        ca_par_devise: {},
      });
    }
    for (const a of achats) {
      const cle = providerMap.has(a.provider) ? a.provider : "autres";
      const p = providerMap.get(cle)!;
      p.nombre += 1;
      if (a.paye) {
        p.commandes_payees += 1;
        p.ca_mad_estime = arrondi(p.ca_mad_estime + enMad(a.montant, a.devise), 2);
        ajouterDevise(p.ca_par_devise, a.devise, a.montant);
      }
    }
    const totalAchats = achats.length || 1;
    const parProvider: Record<string, any> = {};
    for (const [cle, p] of providerMap) {
      parProvider[cle] = {
        provider: cle,
        nombre: p.nombre,
        commandes_payees: p.commandes_payees,
        part_pct: arrondi((p.nombre / totalAchats) * 100, 1),
        ca_mad_estime: arrondi(p.ca_mad_estime, 2),
        ca_par_devise: finaliserDevises(p.ca_par_devise),
      };
    }

    // ----- 6. Dernières lignes -------------------------------------------
    const derniersAcheteurs = [...achats]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 30)
      .map((a) => ({
        date: a.date,
        email: a.email,
        produit: a.produit,
        categorie: a.famille,
        montant: a.montant,
        devise: a.devise,
        montant_fcfa_reference: a.montant_fcfa_reference || null,
        pays: a.pays,
        provider: a.provider,
        statut: a.statut,
        paye: a.paye,
        demo_admin: a.demo_admin,
        source: a.source,
      }));

    const derniersTenants = [...agenceTenants]
      .sort((a, b) => horodatage(b.created_at) - horodatage(a.created_at))
      .slice(0, 10)
      .map((t) => ({
        id: texte(t.id),
        nom_entreprise: texte(t.nom_entreprise),
        email: texte(t.email),
        telephone: texte(t.telephone) || null,
        slug: texte(t.slug) || null,
        plan: texte(t.plan) || "essentiel",
        statut: texte(t.statut) || "inconnu",
        pays: libellePays(t.pays, t.pays_label),
        secteur: texte(t.secteur) || null,
        created_at: texte(t.created_at),
      }));

    const derniersLeads = [...agenceLeads]
      .sort((a, b) => horodatage(b.created_at) - horodatage(a.created_at))
      .slice(0, 10)
      .map((l) => ({
        id: texte(l.id),
        nom: texte(l.nom),
        email: texte(l.email),
        telephone: texte(l.telephone) || null,
        entreprise: texte(l.entreprise) || null,
        source: texte(l.source) || "direct",
        statut: texte(l.statut) || "nouveau",
        besoin: texte(l.besoin).slice(0, 220) || null,
        created_at: texte(l.created_at),
      }));

    // ----- 7. Sources (inscriptions / leads / waitlist) -------------------
    const sourcesMap = new Map<
      string,
      { source: string; leads: number; inscriptions: number; waitlist: number; total: number }
    >();
    const sourceVide = (source: string) => {
      let s = sourcesMap.get(source);
      if (!s) {
        s = { source, leads: 0, inscriptions: 0, waitlist: 0, total: 0 };
        sourcesMap.set(source, s);
      }
      return s;
    };
    for (const l of agenceLeads) {
      const s = sourceVide(texte(l.source) || "direct");
      s.leads += 1;
      s.total += 1;
    }
    for (const w of welcomeEmails) {
      const s = sourceVide(texte(w.source) || "direct");
      s.inscriptions += 1;
      s.total += 1;
    }
    for (const w of waitlist) {
      const s = sourceVide(texte(w.source) || "waitlist");
      s.waitlist += 1;
      s.total += 1;
    }
    const parSource = [...sourcesMap.values()].sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.source.localeCompare(b.source);
    });
    const sources = {
      total: parSource.reduce((n, s) => n + s.total, 0),
      leads: parSource.reduce((n, s) => n + s.leads, 0),
      inscriptions: parSource.reduce((n, s) => n + s.inscriptions, 0),
      waitlist: parSource.reduce((n, s) => n + s.waitlist, 0),
      par_source: parSource,
    };

    // ----- 8. Ventes des 7 derniers jours ---------------------------------
    const jours: {
      date: string;
      label: string;
      commandes: number;
      commandes_payees: number;
      ca_mad_estime: number;
      ca_par_devise: Record<string, number>;
    }[] = [];
    const joursParCle = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const ts = maintenant - i * JOUR_MS;
      const date = cleJour(ts);
      jours.push({
        date,
        label: libelleJour(ts),
        commandes: 0,
        commandes_payees: 0,
        ca_mad_estime: 0,
        ca_par_devise: videDevises(),
      });
      joursParCle.set(date, jours.length - 1);
    }
    for (const a of achats) {
      if (a.ts < debut7j) continue;
      const idx = joursParCle.get(cleJour(a.ts));
      if (idx === undefined) continue;
      const j = jours[idx];
      j.commandes += 1;
      if (a.paye) {
        j.commandes_payees += 1;
        j.ca_mad_estime = arrondi(j.ca_mad_estime + enMad(a.montant, a.devise), 2);
        ajouterDevise(j.ca_par_devise, a.devise, a.montant);
      }
    }
    const ventes7j = jours.map((j) => ({
      ...j,
      ca_par_devise: finaliserDevises(j.ca_par_devise),
    }));

    // ----- 9. Réponse ------------------------------------------------------
    const kpis = {
      total_acheteurs: emailsAcheteurs.size,
      total_commandes: achats.length,
      commandes_payees: commandesPayees,
      commandes_kits: orders.length,
      abonnements_total: studioSubs.length + agenceSubs.length + generiquesRetenus.length,
      ca_fcfa: caFinal.XOF ?? 0,
      ca_mad: caFinal.MAD ?? 0,
      ca_eur: caFinal.EUR ?? 0,
      ca_usd: caFinal.USD ?? 0,
      ca_par_devise: caFinal,
      ca_reference_fcfa: arrondi(caReferenceFcfa, 0),
      revenu_total_mad_estime: caMadArrondi,
      ca_encaisse_mad_estime: caMadArrondi,
      ca_7j_mad_estime: ca7jArrondi,
      commandes_7j: commandes7j,
      commandes_payees_7j: commandesPayees7j,
      nouveaux_7j: nouveaux7j,
      abonnes_actifs: abonnesActifs,
      essais: essaisTotal,
      essais_actifs: essaisActifsTotal,
      leads: agenceLeads.length,
      tenants: agenceTenants.length,
      conversations: nbConversationsAgence,
      messages: nbMessagesAgence,
      waitlist: waitlist.length,
      comptes: nbProfiles,
      inscriptions: welcomeEmails.length,
      messages_site_assistant: nbMessagesSite,
      conversations_site_assistant: nbConversationsSite,
      leads_7j: agenceLeads.filter(
        (l) => horodatage(l.created_at) >= debut7j,
      ).length,
      tenants_7j: agenceTenants.filter(
        (t) => horodatage(t.created_at) >= debut7j,
      ).length,
    };

    const abonnements = {
      agence: {
        total: agenceSubs.length,
        actifs: agenceActifs,
        essais: agenceEssais,
        essais_actifs: agenceEssaisActifs,
        par_statut: agenceParStatut,
        par_plan: agenceParPlan,
        ca_par_devise: finaliserDevises(agenceCategories.ca_par_devise),
        ca_mad_estime: arrondi(agenceCategories.ca_mad_estime, 2),
      },
      studio_live: {
        total: studioSubs.length,
        actifs: studioActifs,
        archive: true,
        par_statut: studioParStatut,
        par_plan: studioParPlan,
        ca_par_devise: finaliserDevises(studioCategories.ca_par_devise),
        ca_mad_estime: arrondi(studioCategories.ca_mad_estime, 2),
      },
      generique: generiquesRetenus.length > 0
        ? {
          total: generiquesRetenus.length,
          actifs: generiquesActifs,
          essais: generiquesEssais,
          par_statut: generiqueParStatut,
          par_plan: generiqueParPlan,
        }
        : null,
      essais: {
        total: essaisTotal,
        actifs: essaisActifsTotal,
        studio_live: essaisLive,
        studio_live_actifs: essaisLiveActifs,
        studio_trials: essaisStudio,
        studio_trials_actifs: essaisStudioActifs,
        agence: agenceEssais,
        agence_actifs: agenceEssaisActifs,
        generique: generiquesEssais,
        generique_actifs: generiquesEssaisActifs,
      },
    };

    const meta = {
      genere_at: maintenantIso,
      fuseau: TZ,
      limite_lignes_par_table: LIMITE_LIGNES,
      tables_lues: lues,
      tables_absentes: [...new Set(absentes)],
      tables_repli: replis,
      devises: ORDRE_DEVISES,
      taux_estimation_mad: {
        MAD: 1,
        XOF: MAD_PAR_XOF,
        EUR: arrondi(MAD_PAR_XOF / TAUX_XOF.EUR, 4),
        USD: arrondi(MAD_PAR_XOF / TAUX_XOF.USD, 4),
      },
      regles: {
        ca: "CA encaissé : commandes au statut PAYE ou LIVRE hors démonstrations gratuites (provider=admin) + abonnements actifs/payés (Studio Agence, Studio Live, table subscriptions), dans leur devise locale réellement encaissée.",
        ca_reference_fcfa: "Somme des montants_fcfa de référence des commandes payées hors démonstrations admin + équivalent FCFA des abonnements payés. Ce n'est pas de la trésorerie : le CA réel est dans ca_par_devise.",
        revenu_total_mad_estime: "Conversion indicative des CA par devise en MAD (1 XOF = 0,0164 MAD ; 1 EUR = 655,957 XOF ; 1 USD = 606,06 XOF).",
        deduplication: "book_orders est le détail 1:1 de orders (order_id) : une vente n'est comptée qu'une fois, via orders. transactions (journal de paiement) n'est pas additionné. Une ligne de subscriptions avec le même payment_ref qu'un abonnement Studio Agence n'est comptée qu'une fois.",
        total_commandes: "orders + abonnements Studio Live (legacy_studio_subscriptions) + abonnements Studio Agence (agence_subscriptions) + table unifiée subscriptions (plan_id traduit via pricing_plans, tenant via agence_tenants).",
        total_acheteurs: "E-mails uniques (minuscules) parmi les commandes et les abonnements.",
        nouveaux_7j: "Acheteurs dont le premier achat (commande ou abonnement) date de moins de 7 jours.",
        commandes_7j: "Commandes et abonnements créés sur les 7 derniers jours (tous statuts).",
        abonnes_actifs: "Abonnements actifs non expirés : Studio Agence (statut actif) + Studio Live (ACTIF/PAYE non expiré) + table subscriptions.",
        essais: "Essais gratuits : live_subscriptions/legacy_live_subscriptions + studio_trials + abonnements Studio Agence en essai + essais de la table subscriptions.",
        par_produit: "nombre = toutes les commandes/abonnements de la catégorie ; nombre_payes et CA = commandes payées/livrées (hors démo admin).",
        pays: "Les abonnements sont rattachés au pays du client (tenant pour Studio Agence).",
      },
      notes: [
        "Ebooks et CV Africa ne sont pas journalisés en base (les commandes sont stockées dans le bucket privé ebooks/orders) : comptés à 0 tant qu'aucune commande n'y est présente.",
        "Studio Live est archivé depuis le 15/12/2026 (tables legacy_*) : ses abonnements et son CA historiques restent inclus.",
        "Les abonnements Studio Agence peuvent provenir de agence_subscriptions (essais/ancien flux) et de la table unifiée subscriptions (nouveau flux) : les deux sont additionnés, avec dédoublonnage par payment_ref.",
        "Les montants sont arrondis à 2 décimales ; les estimations MAD sont indicatives.",
      ],
    };

    return json(
      {
        success: true,
        genere_at: maintenantIso,
        admin: { email: utilisateur.email ?? null },
        kpis,
        par_produit: parProduit,
        par_pays: parPays,
        par_provider: parProvider,
        abonnements,
        derniers_acheteurs: derniersAcheteurs,
        derniers_tenants: derniersTenants,
        derniers_leads: derniersLeads,
        sources,
        ventes_7j: ventes7j,
        meta,
      },
      200,
      { "Cache-Control": "no-store" },
    );
  } catch (e) {
    console.error("admin-stats :", e);
    return erreur("Statistiques momentanément indisponibles.", 500);
  }
});

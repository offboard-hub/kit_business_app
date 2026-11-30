// ============================================================================
//  BOOK DELIVERY — orchestre le livre + les prompts, stocke chaque morceau,
//  PDF, email unique et liens protégés.
//  Les anciennes offres `sheet` et `site` restent livrables lorsqu'une commande
//  a déjà été payée, mais ne font plus partie du Pack Complet.
// ============================================================================

import { SITE_URL, OFFRES } from "./config.ts";
import { convertirDepuisXof } from "./countries.ts";
import { adminClient } from "./supabase.ts";
import { emailBookHtml, envoyerEmail } from "./delivery.ts";
import {
  CHAPITRES_FIXES,
  type ChapitreLivre,
  type PromptBook,
  type SheetValeurs,
  BLOCS_PAGES,
  type PageBook,
  type PackPrompts,
  type ProfilBook,
  apercuDepuisModele,
  planParDefaut,
  validerChapitre,
} from "./book-types.ts";
import {
  type ContexteBook,
  genererChapitreBook,
  genererPromptsBook,
  genererSheetValeursBook,
} from "./book-ai.ts";
import {
  type ContexteBookV2,
  genererPagesBloc,
  genererPromptsPack,
  genererSiteVitrine,
  nettoyerProfilBook,
  controlerQualite,
} from "./book-ai-v2.ts";
import { construirePdfLivreV2, construirePdfPackV2, type MetaBookV2 } from "./book-pdf-v2.ts";
import { construirePdfLivre, construirePdfPrompts, type MetaPdf } from "./book-pdf.ts";
import { construireXlsxSheet } from "./book-sheet-v2.ts";
import { creerFeuilleGoogle } from "./book-google-sheet.ts";
import { construireSiteSecours } from "./site-secours.ts";

type TypeBook = "livre" | "prompts" | "sheet" | "site";

export interface BookOrder {
  id: string;
  order_id: string;
  user_id: string | null;
  email: string;
  prenom: string | null;
  nom_projet: string;
  metier_code: string;
  metier_label: string | null;
  activite: string | null;
  description: string | null;
  pays_code: string;
  pays_label: string | null;
  devise: string;
  montant_fcfa: number;
  montant_local: number;
  offre: "livre" | "prompts" | "sheet" | "site" | "pack";
  access_token: string;
  access_expires_at?: string | null;
  cas: "lancement" | "activite_existante";
  probleme: string | null;
  statut: string;
  attempts?: number;
  locked_at?: string | null;
  delivered_email?: boolean;
  email_error?: string | null;
  updated_at?: string;
}

export async function chargerBookOrderParOrder(orderId: string): Promise<BookOrder | null> {
  const { data } = await adminClient()
    .from("book_orders")
    .select("*")
    .eq("order_id", orderId)
    .maybeSingle();
  return (data as BookOrder | null) ?? null;
}

export async function chargerBookOrderParToken(token: string): Promise<BookOrder | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const { data } = await adminClient()
    .from("book_orders")
    .select("*")
    .eq("access_token", token)
    .maybeSingle();
  if (!data) return null;
  const expiration = (data as BookOrder).access_expires_at;
  if (expiration && new Date(expiration).getTime() < Date.now()) return null;
  return data as BookOrder;
}

function produitsPourOffre(offre: BookOrder["offre"]): TypeBook[] {
  // Pack Complet = livre + prompts (le Sheet et le site vitrine ne sont plus vendus).
  if (offre === "pack") return ["livre", "prompts"];
  return [offre];
}

function libelleProduit(type: TypeBook): string {
  return type === "livre"
    ? "Livre stratégique (PDF)"
    : type === "prompts"
    ? "15 prompts + 10 scripts WhatsApp (PDF + web)"
    : type === "sheet"
    ? "Sheet de gestion (Google Sheet / Excel)"
    : "Site vitrine";
}

async function sourcesPour(pays: string, metier: string): Promise<ContexteBook["sources"]> {
  const { data } = await adminClient()
    .from("sources_data")
    .select("chiffre, libelle, source, annee, metier_code")
    .eq("pays_code", pays);
  return (data ?? []).filter((s: Record<string, unknown>) =>
    String(s.metier_code ?? "").toLowerCase() === metier.toLowerCase() ||
    String(s.metier_code ?? "").toLowerCase() === "general"
  ).map((s: Record<string, unknown>) => ({
    chiffre: String(s.chiffre ?? ""),
    libelle: s.libelle ? String(s.libelle) : null,
    source: String(s.source ?? ""),
    annee: Number(s.annee ?? 0),
  })).filter((s) => s.chiffre && s.source && s.annee > 0);
}

function contexteDepuis(bo: BookOrder, sources: ContexteBook["sources"]): ContexteBook {
  return {
    metierLabel: bo.metier_label || bo.metier_code,
    activite: bo.activite || bo.metier_label || bo.metier_code,
    description: bo.description,
    paysLabel: bo.pays_label || bo.pays_code,
    devise: bo.devise,
    prenom: bo.prenom,
    sources,
  };
}

async function mapLimite<T, R>(
  elements: readonly T[],
  limite: number,
  traitement: (element: T, index: number) => Promise<R>,
): Promise<R[]> {
  const resultats: R[] = new Array(elements.length);
  let prochain = 0;
  const ouvriers = Array.from({ length: Math.min(limite, elements.length) }, async () => {
    while (true) {
      const index = prochain++;
      if (index >= elements.length) return;
      resultats[index] = await traitement(elements[index], index);
    }
  });
  await Promise.all(ouvriers);
  return resultats;
}

function chapitreFallback(contexte: ContexteBook, chapitre: { numero: number; titre: string }): ChapitreLivre {
  return validerChapitre({
    numero: chapitre.numero,
    titre: chapitre.titre,
    accroche: `Repères pratiques pour ${contexte.metierLabel} en ${contexte.paysLabel}.`,
    chiffres_cles: [],
    sections: [
      {
        sous_titre: "Ce qu'il faut comprendre",
        texte: `Ce chapitre vous aide à structurer ${chapitre.titre.toLowerCase()} pour votre activité ${contexte.activite}.`,
      },
      {
        sous_titre: "À faire dans votre contexte",
        texte: `Vérifiez les prix, les obligations et les fournisseurs locaux en ${contexte.paysLabel} avant de décider.`,
      },
      {
        sous_titre: "Point de contrôle",
        texte: "Notez vos hypothèses, comparez au moins trois options et fixez un indicateur à suivre chaque mois.",
      },
    ],
    tableau: {
      titre: "Plan de travail",
      colonnes: ["Étape", "Action", "Indicateur"],
      lignes: [
        ["1", "Collecter les informations locales", "3 sources vérifiées"],
        ["2", "Chiffrer les options", "Coût complet"],
        ["3", "Décider et tester", "Résultat sous 30 jours"],
      ],
    },
    exemple_chiffre: "Estimation à construire avec vos propres prix : additionnez vos coûts fixes et divisez par votre marge unitaire.",
    checklist: ["Vérifier les prix locaux", "Lister les obligations", "Tester l'offre"],
    erreurs_a_eviter: ["Décider sans données locales", "Oublier les coûts cachés"],
  }, chapitre.numero);
}

async function produireLivre(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  const plan = planParDefaut(contexte.metierLabel, contexte.paysLabel);
  const chapitres = await mapLimite<
    { numero: number; titre: string; objectif: string },
    ChapitreLivre
  >(CHAPITRES_FIXES, 3, async (chapitre) => {
    let contenu: ChapitreLivre;
    try {
      contenu = await genererChapitreBook(contexte, chapitre.numero);
    } catch (erreur) {
      console.warn(`book-delivery : fallback chapitre ${chapitre.numero}`, erreur);
      contenu = chapitreFallback(contexte, chapitre);
    }
    await admin.from("book_chapters").upsert({
      book_product_id: produitId,
      numero: chapitre.numero,
      payload: contenu,
    }, { onConflict: "book_product_id,numero" });
    return contenu;
  });

  const meta: MetaPdf = {
    prenom: bo.prenom,
    nomProjet: bo.nom_projet,
    metierLabel: contexte.metierLabel,
    paysLabel: contexte.paysLabel,
    devise: bo.devise,
    date: new Date().toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" }),
  };
  const pdf = await construirePdfLivre(plan, chapitres, meta);
  const chemin = `${bo.id}/livre.pdf`;
  const { error } = await admin.storage.from("book-files").upload(chemin, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(`Stockage du livre impossible : ${error.message}`);

  await admin.from("book_products").update({
    statut: "PRET",
    pdf_path: chemin,
    storage_path: chemin,
    preview_json: { plan, chapitres },
    error_message: null,
  }).eq("id", produitId);
}

async function produirePrompts(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  let prompts: PromptBook[];
  try {
    prompts = await genererPromptsBook(contexte);
  } catch (erreur) {
    console.warn("book-delivery : fallback prompts", erreur);
    prompts = apercuDepuisModele({
      metierLabel: contexte.metierLabel,
      paysLabel: contexte.paysLabel,
      devise: bo.devise,
      sources: contexte.sources,
    }).prompts.extraits as PromptBook[];
  }

  const meta: MetaPdf = {
    prenom: bo.prenom,
    nomProjet: bo.nom_projet,
    metierLabel: contexte.metierLabel,
    paysLabel: contexte.paysLabel,
    devise: bo.devise,
    date: new Date().toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" }),
  };
  const pdf = await construirePdfPrompts(prompts, meta);
  const chemin = `${bo.id}/prompts.pdf`;
  const { error } = await admin.storage.from("book-files").upload(chemin, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(`Stockage des prompts impossible : ${error.message}`);

  await admin.from("book_products").update({
    statut: "PRET",
    pdf_path: chemin,
    storage_path: chemin,
    preview_json: { prompts },
    error_message: null,
  }).eq("id", produitId);
}

async function produireSheet(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  let valeurs: SheetValeurs;
  try {
    valeurs = await genererSheetValeursBook(contexte);
  } catch (erreur) {
    console.warn("book-delivery : fallback sheet", erreur);
    valeurs = {
      budget_demarrage: [{ poste: "Matériel", montant: 0, note: "estimation à compléter" }],
      couts_mensuels: [{ poste: "Charges", montant: 0, note: "estimation à compléter" }],
      prix: [{ produit: "Offre", cout: 0, prix: 0, quantite: 0 }],
      ventes: Array.from({ length: 12 }, (_, i) => ({ mois: `Mois ${i + 1}`, ventes: 0, clients: 0 })),
    };
  }

  const xlsx = construireXlsxSheet(valeurs, bo.devise);
  const chemin = `${bo.id}/sheet-${Date.now()}.xlsx`;
  const { error } = await admin.storage.from("book-files").upload(chemin, xlsx, {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    upsert: true,
  });
  if (error) throw new Error(`Stockage du sheet impossible : ${error.message}`);

  let google: { url: string; copieUrl: string } | null = null;
  try {
    const cree = await creerFeuilleGoogle(
      valeurs,
      bo.devise,
      `e-booklive — ${bo.metier_label || bo.metier_code} — ${bo.pays_label || bo.pays_code}`,
    );
    google = { url: cree.url, copieUrl: cree.copieUrl };
    await admin.from("sheet_links").upsert({
      metier_code: bo.metier_code,
      pays_code: bo.pays_code,
      url: cree.copieUrl,
      template_version: "google-v1",
    }, { onConflict: "metier_code,pays_code" });
  } catch (erreurGoogle) {
    console.warn("book-delivery : Google Sheet indisponible, repli XLSX", erreurGoogle);
  }

  await admin.from("book_products").update({
    statut: "PRET",
    storage_path: chemin,
    sheet_url: google?.copieUrl ?? null,
    preview_json: {
      valeurs,
      devise: bo.devise,
      google_sheet: google?.url ?? null,
      copie: google?.copieUrl ?? null,
    },
    error_message: null,
  }).eq("id", produitId);
}

function sleep(ms: number): Promise<never> {
  return new Promise((_, rej) => setTimeout(() => rej(new Error("Délai dépassé")), ms));
}

async function avecDelai<T>(promesse: Promise<T>, ms: number, libelle: string): Promise<T> {
  return await Promise.race([
    promesse,
    sleep(ms).catch(() => {
      throw new Error(`${libelle} : délai de ${Math.round(ms / 1000)} s dépassé.`);
    }),
  ]);
}

async function produireLivreV2(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  const { data: commande } = await admin
    .from("orders")
    .select("whatsapp, indicatif")
    .eq("id", bo.order_id)
    .maybeSingle();

  const contexteV2: ContexteBookV2 = {
    ...contexte,
    paysCode: bo.pays_code,
    whatsapp: String(commande?.whatsapp ?? ""),
    objectif: "Structurer et développer l'activité",
    cas: bo.cas ?? "lancement",
    probleme: bo.probleme ?? "",
  };
  const profil = await nettoyerProfilBook(contexteV2);
  const pages: PageBook[] = [];

  // Deux blocs en parallèle : le temps total reste sous la limite des Edge
  // Functions, sans saturer les modèles (retry/backoff en cas de 429).
  const resultats = await mapLimite(BLOCS_PAGES, 2, async (bloc) => {
    try {
      const pagesBloc = await genererPagesBloc(profil, contexteV2, bloc);
      for (const page of pagesBloc) {
        await admin.from("book_chapters").upsert({
          book_product_id: produitId,
          numero: page.numero,
          payload: page,
        }, { onConflict: "book_product_id,numero" });
      }
      return pagesBloc;
    } catch (erreur) {
      // Un bloc en échec ne doit pas annuler les autres : la reprise
      // régénérera les pages manquantes plus tard.
      console.warn(
        `book-delivery : bloc de pages ${bloc.bloc} en échec`,
        erreur instanceof Error ? erreur.message : erreur,
      );
      return [] as PageBook[];
    }
  });
  for (const pagesBloc of resultats) pages.push(...pagesBloc);

  if (pages.length < 6) {
    throw new Error(
      `Génération du livre insuffisante (${pages.length} pages). Réessayez dans un instant.`,
    );
  }

  const triees = pages.sort((a, b) => a.numero - b.numero).slice(0, 22);
  const problemes = controlerQualite(profil, triees, {
    prompts_ia: [],
    scripts_whatsapp: [],
  });
  if (problemes.length) console.warn("book-delivery : contrôle qualité livre", problemes);

  const meta: MetaBookV2 = {
    prenom: bo.prenom,
    nomProjet: bo.nom_projet,
    metierLabel: contexte.metierLabel,
    paysLabel: contexte.paysLabel,
    devise: bo.devise,
    whatsapp: contexteV2.whatsapp,
    date: new Date().toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" }),
  };
  const pdf = await construirePdfLivreV2(triees, profil, meta);
  const chemin = `${bo.id}/livre.pdf`;
  const { error } = await admin.storage.from("book-files").upload(chemin, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(`Stockage du livre impossible : ${error.message}`);

  await admin.from("book_products").update({
    statut: "PRET",
    pdf_path: chemin,
    storage_path: chemin,
    preview_json: { profil, pages: triees },
    error_message: null,
  }).eq("id", produitId);
}

async function produirePromptsV2(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  const { data: commande } = await admin
    .from("orders")
    .select("whatsapp, indicatif")
    .eq("id", bo.order_id)
    .maybeSingle();
  const contexteV2: ContexteBookV2 = {
    ...contexte,
    paysCode: bo.pays_code,
    whatsapp: String(commande?.whatsapp ?? ""),
    objectif: "Structurer et développer l'activité",
    cas: bo.cas ?? "lancement",
    probleme: bo.probleme ?? "",
  };
  const profil = await nettoyerProfilBook(contexteV2);
  const pack = await genererPromptsPack(profil);

  const meta: MetaBookV2 = {
    prenom: bo.prenom,
    nomProjet: bo.nom_projet,
    metierLabel: contexte.metierLabel,
    paysLabel: contexte.paysLabel,
    devise: bo.devise,
    whatsapp: contexteV2.whatsapp,
    date: new Date().toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" }),
  };
  const pdf = await construirePdfPackV2(pack, meta);
  const chemin = `${bo.id}/prompts.pdf`;
  const { error } = await admin.storage.from("book-files").upload(chemin, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(`Stockage des prompts impossible : ${error.message}`);

  await admin.from("book_products").update({
    statut: "PRET",
    pdf_path: chemin,
    storage_path: chemin,
    preview_json: { profil, ...pack },
    error_message: null,
  }).eq("id", produitId);
}

async function produireSite(
  bo: BookOrder,
  contexte: ContexteBook,
  produitId: string,
): Promise<void> {
  const admin = adminClient();
  const { data: commande } = await admin
    .from("orders")
    .select("whatsapp")
    .eq("id", bo.order_id)
    .maybeSingle();
  const contexteV2: ContexteBookV2 = {
    ...contexte,
    paysCode: bo.pays_code,
    whatsapp: String(commande?.whatsapp ?? ""),
    objectif: "Structurer et développer l'activité",
    cas: bo.cas ?? "lancement",
    probleme: bo.probleme ?? "",
  };
  const profil = await nettoyerProfilBook(contexteV2);
  const offres = (["livre", "prompt", "pack"] as const).map((type) => ({
    titre: OFFRES[type].titre,
    prix: Math.round(convertirDepuisXof(OFFRES[type].prixFcfa, bo.devise)),
  }));
  const html = await Promise.race([
    genererSiteVitrine(profil, [], offres),
    new Promise<string>((_, rej) => {
      setTimeout(() => rej(new Error("Site vitrine : délai IA dépassé")), 25_000);
    }),
  ]).catch((erreur) => {
    console.warn("book-delivery : site vitrine de secours", erreur);
    return construireSiteSecours(profil, {
      nomProjet: bo.nom_projet,
      metier: bo.metier_label ?? bo.metier_code,
      pays: bo.pays_label ?? bo.pays_code,
      devise: bo.devise,
      whatsapp: String(commande?.whatsapp ?? ""),
      probleme: bo.probleme,
      cas: bo.cas,
    }, offres);
  });

  const chemin = `${bo.id}/site-${Date.now()}.html`;
  const { error } = await admin.storage.from("book-files").upload(chemin, new TextEncoder().encode(html), {
    contentType: "text/html; charset=utf-8",
    upsert: true,
  });
  if (error) throw new Error(`Stockage du site impossible : ${error.message}`);

  await admin.from("book_products").update({
    statut: "PRET",
    storage_path: chemin,
    preview_json: { profil, offres },
    error_message: null,
  }).eq("id", produitId);
}

export async function livrerBookOrder(orderId: string): Promise<void> {
  const admin = adminClient();
  const bo = await chargerBookOrderParOrder(orderId);
  if (!bo) throw new Error("Commande livre introuvable.");
  if (bo.statut === "LIVRE") return;

  // Verrou atomique : un seul worker génère à la fois. Reprise possible après
  // un échec (`ERREUR`) ou après 10 min si un worker a été interrompu, avec
  // un maximum de 5 tentatives pour éviter les boucles infinies.
  const { data: etatActuel } = await admin
    .from("book_orders")
    .select("statut, updated_at, attempts")
    .eq("id", bo.id)
    .maybeSingle();
  if (!etatActuel) throw new Error("Commande livre introuvable.");
  if (etatActuel.statut === "LIVRE") return;

  const tentatives = Number(etatActuel.attempts ?? 0);
  if (tentatives >= 5) {
    await admin
      .from("book_orders")
      .update({ statut: "ERREUR" })
      .eq("id", bo.id)
      .not("statut", "eq", "LIVRE");
    console.error("book-delivery : nombre maximal de tentatives atteint", {
      book_order: bo.id,
      attempts: tentatives,
    });
    return;
  }

  if (etatActuel.statut === "EN_COURS") {
    const age = Date.now() - new Date(String(etatActuel.updated_at)).getTime();
    if (Number.isFinite(age) && age < 10 * 60 * 1000) {
      console.log("book-delivery : génération déjà en cours", { book_order: bo.id });
      return;
    }
    console.warn("book-delivery : reprise d'un verrou expiré", { book_order: bo.id, age });
  }

  const { data: verrou } = await admin
    .from("book_orders")
    .update({
      statut: "EN_COURS",
      paid_at: new Date().toISOString(),
      attempts: tentatives + 1,
      locked_at: new Date().toISOString(),
    })
    .eq("id", bo.id)
    .eq("updated_at", String(etatActuel.updated_at))
    .select("id")
    .maybeSingle();
  if (!verrou) {
    // Un autre worker a pris le verrou entre-temps.
    console.log("book-delivery : verrou déjà pris", { book_order: bo.id });
    return;
  }

  const { data: paiement } = await admin
    .from("orders")
    .select("numero_commande, provider, montant_local, devise_locale, montant_fcfa")
    .eq("id", bo.order_id)
    .maybeSingle();

  const sources = await sourcesPour(bo.pays_code, bo.metier_code);
  const contexte = contexteDepuis(bo, sources);
  const types = produitsPourOffre(bo.offre);
  const produits: Array<{ type: TypeBook; libelle: string }> = [];
  let erreurGlobale: string | null = null;

  // Reprise : on ne régénère pas les produits déjà prêts.
  const { data: existants } = await admin
    .from("book_products")
    .select("type, statut")
    .eq("book_order_id", bo.id);
  const dejaPrets = new Set(
    (existants ?? [])
      .filter((produit: Record<string, unknown>) => produit.statut === "PRET")
      .map((produit: Record<string, unknown>) => String(produit.type)),
  );

  const traiterProduit = async (type: TypeBook): Promise<void> => {
    if (dejaPrets.has(type)) {
      produits.push({ type, libelle: libelleProduit(type) });
      return;
    }

    const { data: produit, error } = await admin.from("book_products").upsert({
      book_order_id: bo.id,
      type,
      statut: "EN_COURS",
      error_message: null,
    }, { onConflict: "book_order_id,type" }).select("id").single();
    if (error || !produit) {
      erreurGlobale = `Création du produit ${type} impossible.`;
      return;
    }

    try {
      if (type === "livre") await produireLivreV2(bo, contexte, String(produit.id));
      if (type === "prompts") await produirePromptsV2(bo, contexte, String(produit.id));
      if (type === "sheet") await avecDelai(produireSheet(bo, contexte, String(produit.id)), 90_000, "Sheet");
      if (type === "site") await avecDelai(produireSite(bo, contexte, String(produit.id)), 75_000, "Site vitrine");
      produits.push({ type, libelle: libelleProduit(type) });
    } catch (erreur) {
      const message = erreur instanceof Error ? erreur.message : String(erreur);
      erreurGlobale = message;
      await admin.from("book_products").update({
        statut: "ERREUR",
        error_message: message.slice(0, 1000),
      }).eq("id", produit.id);
    }
  };

  // Le livre et les prompts sont indépendants : on les génère en parallèle pour
  // tenir dans la limite de temps des Edge Functions, même en cas de charge.
  await Promise.all(types.map(traiterProduit));

  if (produits.length === 0) {
    await admin.from("book_orders").update({
      statut: "ERREUR",
      delivered_at: new Date().toISOString(),
    }).eq("id", bo.id);
    throw new Error(erreurGlobale ?? "Aucun produit généré.");
  }

  const complet = produits.length === types.length;
  const dernierEssai = tentatives + 1 >= 5;

  await admin.from("book_orders").update({
    statut: complet ? "LIVRE" : "ERREUR",
    delivered_at: new Date().toISOString(),
    locked_at: null,
  }).eq("id", bo.id);

  if (complet) {
    await admin.from("orders").update({
      statut: "LIVRE",
      delivered_at: new Date().toISOString(),
    }).eq("id", bo.order_id).in("statut", ["PAYE", "EN_COURS"]);
  }

  // Email : un seul envoi par commande. En cas d'échec partiel, on attend la
  // reprise ; le dernier essai envoie quand même ce qui est prêt.
  if (!complet && !dernierEssai) {
    console.warn("book-delivery : livraison partielle, email reporté à la reprise", {
      book_order: bo.id,
      produits: produits.map((p) => p.type),
    });
    if (erreurGlobale) console.warn("book-delivery : erreur partielle", erreurGlobale);
    return;
  }

  const { data: emailClaim } = await admin
    .from("book_orders")
    .update({ delivered_email: true, email_error: null })
    .eq("id", bo.id)
    .eq("delivered_email", false)
    .select("id")
    .maybeSingle();
  if (!emailClaim) {
    console.log("book-delivery : email déjà envoyé", { book_order: bo.id });
    return;
  }

  const html = emailBookHtml({
    prenom: bo.prenom,
    numeroCommande: paiement?.numero_commande ?? null,
    nomProjet: bo.nom_projet,
    metierLabel: bo.metier_label ?? bo.metier_code,
    paysLabel: bo.pays_label ?? bo.pays_code,
    offre: bo.offre === "pack" ? "Pack Complet (Livre + Prompts)" : libelleProduit(bo.offre),
    accessToken: bo.access_token,
    produits,
    paiement: paiement
      ? {
        provider: paiement.provider,
        montant: paiement.montant_local,
        devise: paiement.devise_locale,
        montantFcfa: paiement.montant_fcfa,
      }
      : undefined,
  });

  // Envoi de l'email de livraison : un nouvel essai en cas d'erreur réseau
  // transitoire, puis trace explicite si Resend refuse toujours.
  let envoi = await envoyerEmail({
    to: bo.email,
    subject: `Vos produits sont prêts — ${bo.nom_projet}`,
    html,
  });
  if (!envoi.ok) {
    await new Promise<void>((resolve) => setTimeout(resolve, 1500));
    envoi = await envoyerEmail({
      to: bo.email,
      subject: `Vos produits sont prêts — ${bo.nom_projet}`,
      html,
    });
  }
  if (!envoi.ok) {
    console.error("book-delivery : email de livraison non envoyé", {
      book_order: bo.id,
      email: bo.email,
      error: envoi.error,
    });
    await admin.from("book_orders").update({
      delivered_email: false,
      email_error: String(envoi.error ?? "envoi impossible").slice(0, 500),
    }).eq("id", bo.id);
  }

  if (erreurGlobale) {
    console.warn("book-delivery : livraison partielle", erreurGlobale);
  }

  console.log("book-delivery : terminé", {
    book_order: bo.id,
    produits: produits.map((p) => p.type),
    site: SITE_URL,
  });
}

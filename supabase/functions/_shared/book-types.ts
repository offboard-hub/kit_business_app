// ============================================================================
//  BOOK — types, plan fixe, aperçus gratuits et garde-fous statistiques.
// ============================================================================

export type TypeBookProduit = "livre" | "prompts" | "sheet" | "site";

export interface ChiffreCle {
  valeur: string;
  libelle: string;
  source: string;
  annee: number | null;
}

export interface SectionLivre {
  sous_titre: string;
  texte: string;
}

export interface TableauLivre {
  titre: string;
  colonnes: string[];
  lignes: string[][];
}

export interface ChapitreLivre {
  numero: number;
  titre: string;
  accroche: string;
  chiffres_cles: ChiffreCle[];
  sections: SectionLivre[];
  tableau: TableauLivre;
  exemple_chiffre: string;
  checklist: string[];
  erreurs_a_eviter: string[];
}

export interface PlanLivre {
  titre: string;
  sous_titre: string;
  chapitres: Array<{ numero: number; titre: string; objectif: string }>;
}

export interface PromptBook {
  categorie: string;
  titre: string;
  objectif: string;
  prompt: string;
  variables_a_remplacer: string[];
  exemple_de_resultat: string;
}

export interface SheetValeurs {
  budget_demarrage: Array<{ poste: string; montant: number; note?: string }>;
  couts_mensuels: Array<{ poste: string; montant: number; note?: string }>;
  prix: Array<{ produit: string; cout: number; prix: number; quantite: number }>;
  ventes: Array<{ mois: string; ventes: number; clients: number }>;
}

export const CHAPITRES_FIXES: ReadonlyArray<{ numero: number; titre: string; objectif: string }> = [
  { numero: 1, titre: "Analyse du marché", objectif: "Comprendre la demande, la concurrence et le positionnement." },
  { numero: 2, titre: "Client idéal", objectif: "Décrire précisément le client qui achètera et pourquoi." },
  { numero: 3, titre: "Capital et coûts de démarrage", objectif: "Chiffrer le lancement sans sous-estimer." },
  { numero: 4, titre: "Rentabilité et marges", objectif: "Calculer prix, coûts, marge et seuil de rentabilité." },
  { numero: 5, titre: "Fournisseurs et équipements", objectif: "Choisir les bons fournisseurs et investissements." },
  { numero: 6, titre: "Cadre légal et démarches", objectif: "Respecter les obligations locales." },
  { numero: 7, titre: "Acquisition de clients", objectif: "Construire un plan d'acquisition mesurable." },
  { numero: 8, titre: "Organisation et équipe", objectif: "Répartir le travail et éviter la surcharge." },
  { numero: 9, titre: "Erreurs fréquentes et risques", objectif: "Anticiper les pièges et les risques." },
  { numero: 10, titre: "Plan d'action sur 90 jours", objectif: "Passer à l'action semaine après semaine." },
];

export function planParDefaut(metierLabel: string, paysLabel: string): PlanLivre {
  return {
    titre: `Le Livre Stratégique — ${metierLabel}`,
    sous_titre: `Guide opérationnel pour entreprendre en ${paysLabel}`,
    chapitres: CHAPITRES_FIXES.map((c) => ({ ...c })),
  };
}

export function sourcesEnTexte(
  sources: Array<{ chiffre: string; libelle: string | null; source: string; annee: number }>,
): string {
  if (!sources.length) {
    return "Aucune donnée source vérifiée n'est disponible pour ce pays et ce métier. " +
      "N'invente aucun chiffre : utilise « estimation » avec le calcul détaillé, ou n'écris pas de chiffre.";
  }
  return sources.map((s, i) =>
    `${i + 1}. ${s.libelle ?? "Donnée"} : ${s.chiffre} — source : ${s.source}, année ${s.annee}.`
  ).join("\n");
}

export function nettoyerTexte(valeur: unknown, max = 4000): string {
  return String(valeur ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function validerChapitre(
  valeur: unknown,
  numero: number,
): ChapitreLivre {
  const objet = (valeur ?? {}) as Record<string, unknown>;
  const tire = (cle: string) => nettoyerTexte(objet[cle], 5000);
  const sections = Array.isArray(objet.sections)
    ? objet.sections as Array<Record<string, unknown>>
    : [];
  const chiffres = Array.isArray(objet.chiffres_cles)
    ? objet.chiffres_cles as Array<Record<string, unknown>>
    : [];
  const tableau = (objet.tableau ?? {}) as Record<string, unknown>;
  const lignes = Array.isArray(tableau.lignes)
    ? tableau.lignes as Array<Array<unknown>>
    : [];

  const sectionsPropres = sections
    .map((s) => ({
      sous_titre: nettoyerTexte(s.sous_titre, 180),
      texte: nettoyerTexte(s.texte, 2500),
    }))
    .filter((s) => s.sous_titre && s.texte)
    .slice(0, 6);

  if (!tire("titre")) throw new Error("Chapitre sans titre.");
  if (sectionsPropres.length < 3) throw new Error("Chapitre avec moins de 3 sections.");
  if (lignes.length < 2) throw new Error("Chapitre sans tableau exploitable.");

  const chiffresPropres: ChiffreCle[] = chiffres
    .map((c) => ({
      valeur: nettoyerTexte(c.valeur, 80),
      libelle: nettoyerTexte(c.libelle, 200),
      source: nettoyerTexte(c.source, 200),
      annee: Number.isFinite(Number(c.annee)) ? Number(c.annee) : null,
    }))
    .filter((c) => c.valeur && c.libelle && c.source && c.annee !== null)
    .slice(0, 3);

  return {
    numero,
    titre: tire("titre").slice(0, 180),
    accroche: tire("accroche").slice(0, 500),
    chiffres_cles: chiffresPropres,
    sections: sectionsPropres,
    tableau: {
      titre: nettoyerTexte(tableau.titre, 180) || "Tableau de synthèse",
      colonnes: Array.isArray(tableau.colonnes)
        ? tableau.colonnes.map((c) => nettoyerTexte(c, 80)).slice(0, 5)
        : [],
      lignes: lignes
        .map((l) => (Array.isArray(l) ? l.map((v) => nettoyerTexte(v, 220)).slice(0, 5) : []))
        .filter((l) => l.length >= 2)
        .slice(0, 10),
    },
    exemple_chiffre: tire("exemple_chiffre").slice(0, 800),
    checklist: Array.isArray(objet.checklist)
      ? objet.checklist.map((v) => nettoyerTexte(v, 220)).filter(Boolean).slice(0, 8)
      : [],
    erreurs_a_eviter: Array.isArray(objet.erreurs_a_eviter)
      ? objet.erreurs_a_eviter.map((v) => nettoyerTexte(v, 220)).filter(Boolean).slice(0, 8)
      : [],
  };
}

export function validerPrompts(valeur: unknown): PromptBook[] {  const objet = (valeur ?? {}) as Record<string, unknown>;
  const liste = Array.isArray(objet.prompts) ? objet.prompts : [];
  const prompts = liste.map((item) => {
    const p = item as Record<string, unknown>;
    const prompt = nettoyerTexte(p.prompt, 3000);
    const declarees = Array.isArray(p.variables_a_remplacer)
      ? p.variables_a_remplacer.map((v) => nettoyerTexte(v, 80)).filter(Boolean)
      : [];
    const trouvees = Array.from(prompt.matchAll(/\{([^{}]+)\}/g))
      .map((m) => nettoyerTexte(m[1], 80))
      .filter(Boolean);
    const variables = Array.from(new Set([...declarees, ...trouvees])).slice(0, 12);

    return {
      categorie: nettoyerTexte(p.categorie, 40),
      titre: nettoyerTexte(p.titre, 160),
      objectif: nettoyerTexte(p.objectif, 300),
      prompt,
      variables_a_remplacer: variables,
      exemple_de_resultat: nettoyerTexte(p.exemple_de_resultat, 1200),
    };
  }).filter((p) => p.titre && p.prompt);

  if (prompts.length < 20) throw new Error("Moins de 20 prompts générés.");
  return prompts.slice(0, 20);
}

export function apercuDepuisModele(params: {
  metierLabel: string;
  paysLabel: string;
  devise: string;
  sources: Array<{ chiffre: string; libelle: string | null; source: string; annee: number }>;
}) {
  const chiffres = params.sources.slice(0, 3).map((s) => ({
    valeur: s.chiffre,
    libelle: s.libelle ?? "Donnée de marché",
    source: s.source,
    annee: s.annee,
  }));

  return {
    livre: {
      sommaire: [
        "Couverture",
        "Sommaire et mode d'emploi",
        "Diagnostic du marché local",
        "Concurrence et positionnement",
        "Client idéal et promesse",
        "Votre offre irrésistible",
        "Prix et marge",
        "Packaging et preuve",
        "Objections et garanties",
        "Choisir vos canaux",
        "Contenu court et vidéos",
        "Live vendeur",
        "WhatsApp Business",
        "Plan de lancement",
        "Convertir sans forcer",
        "Relances et panier",
        "Fidéliser",
        "Mesurer et ajuster",
        "Plan 7 jours — jours 1-2",
        "Plan 7 jours — jours 3-4",
        "Plan 7 jours — jours 5-7",
        "Récapitulatif et mise en ligne",
      ].map((titre, index) => ({ numero: index + 1, titre, objectif: "" })),
      chapitre_extrait: {
        numero: 1,
        titre: "Analyse du marché",
        accroche: `Aperçu du chapitre 1 pour ${params.metierLabel} en ${params.paysLabel}.`,
        sections: [
          { sous_titre: "La demande locale", texte: "Ce chapitre analyse la demande, les habitudes d'achat et les segments porteurs." },
          { sous_titre: "La concurrence", texte: "Il identifie les concurrents directs, leurs prix et les espaces de différenciation." },
          { sous_titre: "Votre positionnement", texte: "Il propose un positionnement concret adapté à votre activité et à votre zone." },
        ],
        chiffres_cles: chiffres,
        tableau: {
          titre: "Grille de lecture du marché",
          colonnes: ["Critère", "Observation", "Implication"],
          lignes: [
            ["Demande", "À documenter avec vos sources locales", "Prioriser les segments rentables"],
            ["Concurrence", "Prix et offres à comparer", "Construire une différence visible"],
            ["Risques", "Saisonnalité et dépendance fournisseurs", "Prévoir un plan B"],
          ],
        },
        checklist: ["Lister 5 concurrents", "Interroger 10 clients potentiels", "Vérifier 3 sources locales"],
        erreurs_a_eviter: ["Copier un modèle étranger sans adaptation locale", "Fixer un prix sans calcul de marge"],
      },
      chiffres_cles: chiffres,
    },
    prompts: {
      extraits: [
        {
          categorie: "marketing",
          titre: "Trouver 20 idées de contenu",
          objectif: "Obtenir des idées adaptées à votre clientèle locale.",
          prompt: "Tu es responsable marketing pour {activite} en {pays}. Propose 20 idées de contenu qui répondent aux questions fréquentes de {client} et donnent envie de commander.",
          variables_a_remplacer: ["activite", "pays", "client"],
          exemple_de_resultat: "20 idées classées par thème, avec un appel à l'action.",
        },
        {
          categorie: "vente",
          titre: "Répondre à une objection prix",
          objectif: "Vendre sans casser la marge.",
          prompt: "Rédige une réponse à un client qui dit que {prix} est trop cher pour {produit}. Mets en avant la valeur, la qualité et le coût réel.",
          variables_a_remplacer: ["prix", "produit"],
          exemple_de_resultat: "Une réponse en 5 phrases, orientée valeur.",
        },
        {
          categorie: "finance",
          titre: "Calculer le seuil de rentabilité",
          objectif: "Savoir combien vendre pour couvrir les charges.",
          prompt: "Calcule le seuil de rentabilité de {activite} avec un chiffre d'affaires de {ca}, des charges fixes de {charges_fixes} et un taux de marge de {marge}. Explique le calcul.",
          variables_a_remplacer: ["activite", "ca", "charges_fixes", "marge"],
          exemple_de_resultat: "Un calcul détaillé et un objectif mensuel.",
        },
      ],
      titres: [
        "3 idées de contenu viral", "Script vidéo 1", "Script vidéo 2",
        "Live vendeur", "Description produit", "Réponse objection prix",
        "Réponse objection délai", "Réponse objection confiance",
        "Campagne publicitaire 1", "Campagne publicitaire 2",
        "Créer une offre", "Créer un pack", "Fiche produit",
        "Message de relance", "Demande d'avis",
      ],
    },
    sheet: {
      dashboard: {
        indicateurs: ["Chiffre d'affaires", "Marge brute", "Charges", "Trésorerie"],
        graphiques: ["Ventes par mois", "Marge par produit", "Trésorerie sur 12 mois"],
      },
      premier_onglet: {
        titre: "Budget de démarrage",
        colonnes: ["Poste", "Montant", "Note"],
        lignes: [
          ["Matériel de base", 0, "À compléter"],
          ["Stock initial", 0, "À compléter"],
          ["Communication", 0, "À compléter"],
        ],
        devise: params.devise,
      },
      message: "Le Sheet est offert en bonus dans le Pack Complet. Le site vitrine est une offre séparée.",
    },
  };
}

// ============================================================================
//  V2 — profil nettoyé, livre 22 pages, prompts + scripts WhatsApp.
// ============================================================================

export interface ProfilBook {
  activite_valide: boolean;
  probleme: string;
  activite: string;
  produit_service: string;
  cible: string;
  pays_ville: string;
  zone: "afrique_francophone" | "europe_francophone" | "autre";
  devise: string;
  modele_vente: "produit_physique" | "service_local" | "service_digital" | "b2b" | "mixte";
  paiements_locaux: string[];
  objectif: string;
  niveau_client: "debutant" | "intermediaire" | "avance";
  whatsapp_clean: string;
  whatsapp_valide: boolean;
  nom_activite: string;
  cas_client?: "lancement" | "activite_existante";
  probleme_principal?: string;
}

export interface ChiffrePage {
  valeur: string;
  nature: "fait" | "estimation" | "hypothese";
  logique_ou_source: string;
}

export interface PageBook {
  numero: number;
  titre: string;
  accroche: string;
  paragraphes: string[];
  a_retenir: string;
  tableau: { titre: string; colonnes: string[]; lignes: string[][] };
  checklist: string[];
  modele_a_copier: string;
  chiffres: ChiffrePage[];
  schema_entonnoir: string[];
}

export interface PackPrompts {
  prompts_ia: Array<{ titre: string; objectif: string; prompt_pret_a_copier: string }>;
  scripts_whatsapp: Array<{ situation: string; message_pret_a_envoyer: string }>;
}

export const BLOCS_PAGES: ReadonlyArray<{ bloc: string; numeros: number[] }> = [
  { bloc: "1-5", numeros: [1, 2, 3, 4, 5] },
  { bloc: "6-9", numeros: [6, 7, 8, 9] },
  { bloc: "10-14", numeros: [10, 11, 12, 13, 14] },
  { bloc: "15-22", numeros: [15, 16, 17, 18, 19, 20, 21, 22] },
];

export function profilSecours(params: {
  metierLabel: string;
  activite: string;
  description: string | null;
  paysLabel: string;
  paysCode: string;
  devise: string;
  whatsapp: string;
  objectif?: string;
  cas?: "lancement" | "activite_existante";
  probleme?: string;
}): ProfilBook {
  const europe = ["FR", "BE", "CH", "LU", "MC", "ES", "IT", "PT", "DE", "NL", "AT", "IE"];
  return {
    activite_valide: true,
    probleme: "",
    activite: params.activite || params.metierLabel,
    produit_service: params.metierLabel,
    cible: "Clients locaux",
    pays_ville: params.paysLabel,
    zone: europe.includes(params.paysCode.toUpperCase())
      ? "europe_francophone"
      : "afrique_francophone",
    devise: params.devise,
    modele_vente: "service_local",
    paiements_locaux: [],
    objectif: params.objectif?.trim() || "Structurer et développer l'activité",
    niveau_client: "debutant",
    whatsapp_clean: params.whatsapp.replace(/\D/g, ""),
    whatsapp_valide: params.whatsapp.replace(/\D/g, "").length >= 8,
    nom_activite: params.activite || params.metierLabel,
    cas_client: params.cas ?? "lancement",
    probleme_principal: params.probleme ?? "",
  };
}

export function validerProfil(valeur: unknown, secours: ProfilBook): ProfilBook {
  const o = (valeur ?? {}) as Record<string, unknown>;
  const texte = (cle: string, max = 300) => nettoyerTexte(o[cle], max);
  const modele = texte("modele_vente", 40);
  const niveau = texte("niveau_client", 20);
  const zone = texte("zone", 30);
  const paiements = Array.isArray(o.paiements_locaux)
    ? o.paiements_locaux.map((v) => nettoyerTexte(v, 80)).filter(Boolean).slice(0, 8)
    : secours.paiements_locaux;
  return {
    activite_valide: o.activite_valide !== false,
    probleme: texte("probleme", 500),
    activite: texte("activite", 180) || secours.activite,
    produit_service: texte("produit_service", 180) || secours.produit_service,
    cible: texte("cible", 220) || secours.cible,
    pays_ville: texte("pays_ville", 140) || secours.pays_ville,
    zone: zone === "europe_francophone" || zone === "autre" ? zone : "afrique_francophone",
    devise: texte("devise", 10) || secours.devise,
    modele_vente: ["produit_physique", "service_local", "service_digital", "b2b", "mixte"].includes(modele)
      ? modele as ProfilBook["modele_vente"]
      : secours.modele_vente,
    paiements_locaux: paiements.length ? paiements : secours.paiements_locaux,
    objectif: texte("objectif", 300) || secours.objectif,
    niveau_client: ["debutant", "intermediaire", "avance"].includes(niveau)
      ? niveau as ProfilBook["niveau_client"]
      : "debutant",
    whatsapp_clean: texte("whatsapp_clean", 20).replace(/\D/g, ""),
    whatsapp_valide: o.whatsapp_valide !== false,
    nom_activite: texte("nom_activite", 180) || secours.nom_activite,
    cas_client: o.cas_client === "activite_existante" ? "activite_existante" : "lancement",
    probleme_principal: texte("probleme_principal", 800) || secours.probleme_principal,
  };
}

export function pageSecours(profil: ProfilBook, numero: number): PageBook {
  const titres: Record<number, string> = {
    1: "Couverture",
    2: "Sommaire et mode d'emploi",
    3: "Diagnostic du marché local",
    4: "Concurrence et positionnement",
    5: "Client idéal et promesse",
    6: "Votre offre irrésistible",
    7: "Prix et marge",
    8: "Packaging et preuve",
    9: "Objections et garanties",
    10: "Choisir vos canaux",
    11: "Contenu court et vidéos",
    12: "Live vendeur",
    13: "WhatsApp Business",
    14: "Plan de lancement",
    15: "Convertir sans forcer",
    16: "Relances et panier",
    17: "Fidéliser",
    18: "Mesurer et ajuster",
    19: "Plan 7 jours — jours 1-2",
    20: "Plan 7 jours — jours 3-4",
    21: "Plan 7 jours — jours 5-7",
    22: "Récapitulatif et mise en ligne",
  };
  const titre = titres[numero] ?? `Page ${numero}`;
  return {
    numero,
    titre,
    accroche: `Repères pratiques pour ${profil.activite} en ${profil.pays_ville}.`,
    paragraphes: [
      `Cette page vous aide à avancer sur « ${titre.toLowerCase()} » avec des actions adaptées à votre activité.`,
      `Vérifiez les prix, les canaux et les règles locales avant de décider. Notez vos hypothèses et testez une action à la fois.`,
    ],
    a_retenir: "Une action concrète, un indicateur, une décision.",
    tableau: {
      titre: "Plan de travail",
      colonnes: ["Action", "Indicateur", "Décision"],
      lignes: [
        ["Tester une offre", "Réponses obtenues", "Ajuster ou garder"],
        ["Contacter 10 clients", "Taux de réponse", "Changer de canal"],
        ["Calculer la marge", "Marge unitaire", "Corriger le prix"],
      ],
    },
    checklist: ["Vérifier les prix locaux", "Tester une action", "Noter le résultat"],
    modele_a_copier: "Bonjour, je lance {activite}. Puis-je vous poser 2 questions sur votre besoin ?",
    chiffres: [],
    schema_entonnoir: ["Voir", "Intéressé", "Commander"],
  };
}

export function validerPage(valeur: unknown, numero: number, profil: ProfilBook): PageBook {
  const o = (valeur ?? {}) as Record<string, unknown>;
  const texte = (cle: string, max: number) => nettoyerTexte(o[cle], max);
  const paragraphes = Array.isArray(o.paragraphes)
    ? o.paragraphes.map((v) => nettoyerTexte(v, 900)).filter(Boolean).slice(0, 4)
    : [];
  const tableau = (o.tableau ?? {}) as Record<string, unknown>;
  const lignes = Array.isArray(tableau.lignes) ? tableau.lignes as Array<Array<unknown>> : [];
  const chiffres = Array.isArray(o.chiffres)
    ? o.chiffres.map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      const nature = String(x.nature ?? "hypothese");
      return {
        valeur: nettoyerTexte(x.valeur, 100),
        nature: (["fait", "estimation", "hypothese"].includes(nature) ? nature : "hypothese") as ChiffrePage["nature"],
        logique_ou_source: nettoyerTexte(x.logique_ou_source, 300),
      };
    }).filter((c) => c.valeur).slice(0, 3)
    : [];

  return {
    numero,
    titre: texte("titre", 180) || `Page ${numero}`,
    accroche: texte("accroche", 500),
    paragraphes: paragraphes.length ? paragraphes : pageSecours(profil, numero).paragraphes,
    a_retenir: texte("a_retenir", 500),
    tableau: {
      titre: nettoyerTexte(tableau.titre, 180) || "Tableau de synthèse",
      colonnes: Array.isArray(tableau.colonnes)
        ? tableau.colonnes.map((c) => nettoyerTexte(c, 80)).slice(0, 4)
        : [],
      lignes: lignes.map((l) => Array.isArray(l) ? l.map((v) => nettoyerTexte(v, 220)).slice(0, 4) : [])
        .filter((l) => l.length >= 2).slice(0, 6),
    },
    checklist: Array.isArray(o.checklist)
      ? o.checklist.map((v) => nettoyerTexte(v, 220)).filter(Boolean).slice(0, 6)
      : [],
    modele_a_copier: texte("modele_a_copier", 1200),
    chiffres,
    schema_entonnoir: Array.isArray(o.schema_entonnoir)
      ? o.schema_entonnoir.map((v) => nettoyerTexte(v, 80)).filter(Boolean).slice(0, 5)
      : [],
  };
}

export function validerBlocPages(
  valeur: unknown,
  numeros: number[],
  profil: ProfilBook,
): PageBook[] {
  const o = (valeur ?? {}) as Record<string, unknown>;
  const pages = Array.isArray(o.pages) ? o.pages : [];
  const parNumero = new Map<number, PageBook>();
  for (const p of pages) {
    const n = Number((p as Record<string, unknown>)?.numero);
    if (numeros.includes(n) && !parNumero.has(n)) {
      parNumero.set(n, validerPage(p, n, profil));
    }
  }
  return numeros.map((n) => parNumero.get(n) ?? pageSecours(profil, n));
}

export function validerPackPrompts(valeur: unknown, promptsAttendus = 15, scriptsAttendus = 10): PackPrompts {
  const o = (valeur ?? {}) as Record<string, unknown>;
  const prompts = Array.isArray(o.prompts_ia)
    ? o.prompts_ia.map((p) => {
      const x = (p ?? {}) as Record<string, unknown>;
      return {
        titre: nettoyerTexte(x.titre, 160),
        objectif: nettoyerTexte(x.objectif, 300),
        prompt_pret_a_copier: nettoyerTexte(x.prompt_pret_a_copier, 4000),
      };
    }).filter((p) => p.titre && p.prompt_pret_a_copier).slice(0, promptsAttendus)
    : [];

  const scripts = Array.isArray(o.scripts_whatsapp)
    ? o.scripts_whatsapp.map((s) => {
      const x = (s ?? {}) as Record<string, unknown>;
      return {
        situation: nettoyerTexte(x.situation, 180),
        message_pret_a_envoyer: nettoyerTexte(x.message_pret_a_envoyer, 1200),
      };
    }).filter((s) => s.situation && s.message_pret_a_envoyer).slice(0, scriptsAttendus)
    : [];

  if (prompts.length < promptsAttendus || scripts.length < scriptsAttendus) {
    throw new Error("Pack prompts/scripts incomplet.");
  }
  return { prompts_ia: prompts, scripts_whatsapp: scripts };
}


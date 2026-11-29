// ============================================================================
//  BOOK — types, plan fixe, aperçus gratuits et garde-fous statistiques.
// ============================================================================

export type TypeBookProduit = "livre" | "prompts" | "sheet";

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

export function validerPrompts(valeur: unknown): PromptBook[] {
  const objet = (valeur ?? {}) as Record<string, unknown>;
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
  const plan = planParDefaut(params.metierLabel, params.paysLabel);
  const chiffres = params.sources.slice(0, 3).map((s) => ({
    valeur: s.chiffre,
    libelle: s.libelle ?? "Donnée de marché",
    source: s.source,
    annee: s.annee,
  }));

  return {
    livre: {
      sommaire: plan.chapitres,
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
        "20 idées de contenu", "Objection prix", "Seuil de rentabilité",
        "Plan de lancement", "Script d'appel", "Offre irrésistible",
        "Fiche produit", "Email de relance", "Programme de fidélité",
        "Analyse concurrentielle", "Budget prévisionnel", "Tableau de bord",
        "Recruter un premier employé", "Déléguer sans perdre le contrôle",
        "Contrat de prestation", "Mentions légales", "Politique de remboursement",
        "Gérer un client difficile", "Négocier un fournisseur", "Plan de croissance",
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
      message: "Le lien de copie Google Sheets sera généré après l'achat.",
    },
  };
}

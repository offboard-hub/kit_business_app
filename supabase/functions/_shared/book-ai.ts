// ============================================================================
//  BOOK AI — DeepSeek principal, Gemini en secours, JSON validé.
//  Chaque appel est indépendant : un chapitre = un appel.
// ============================================================================

import { appelDeepSeek, appelGemini, extraireJson } from "./ia.ts";
import {
  CHAPITRES_FIXES,
  type ChapitreLivre,
  type PromptBook,
  type SheetValeurs,
  sourcesEnTexte,
  validerChapitre,
  validerPrompts,
} from "./book-types.ts";

export interface ContexteBook {
  metierLabel: string;
  activite: string;
  description: string | null;
  paysLabel: string;
  devise: string;
  prenom: string | null;
  sources: Array<{ chiffre: string; libelle: string | null; source: string; annee: number }>;
}

const SYSTEME = `Tu es un expert en création d'entreprise en Afrique et dans le monde.
Tu écris pour un entrepreneur débutant, avec des conseils concrets, chiffrés et adaptés au pays.
Règles absolues :
- Chaque chiffre doit avoir une source et une année.
- Si une donnée fiable manque, écris « estimation » et détaille le calcul, ou n'écris aucun chiffre.
- N'invente jamais une statistique, une loi, un prix ou un fournisseur.
- Réponds uniquement en JSON valide, sans texte avant ou après, sans balises Markdown.`;

export async function demanderJson<T>(
  prompt: string,
  valider: (valeur: unknown) => T,
  maxTokens: number,
): Promise<T> {
  let derniereErreur: unknown = null;

  for (let tentative = 0; tentative < 3; tentative++) {
    const utiliserGemini = tentative === 2;
    try {
      const texte = utiliserGemini
        ? await appelGemini(prompt, {
          json: true,
          temperature: 0.4,
          maxTokens,
          timeoutMs: 120_000,
        })
        : await appelDeepSeek(prompt, {
          json: true,
          temperature: 0.35,
          maxTokens,
          systeme: SYSTEME,
          timeoutMs: 120_000,
        });
      const brut = extraireJson<unknown>(texte);
      return valider(brut);
    } catch (erreur) {
      derniereErreur = erreur;
      console.warn(
        `book-ai : tentative ${tentative + 1} échouée (${utiliserGemini ? "Gemini" : "DeepSeek"})`,
        erreur instanceof Error ? erreur.message : erreur,
      );
      // Backoff avant de réessayer (surcharge fournisseur / rate limit).
      await new Promise<void>((resolve) =>
        setTimeout(resolve, tentative === 0 ? 1200 : 3000)
      );
    }
  }

  throw new Error(
    `Génération impossible après 3 tentatives : ${
      derniereErreur instanceof Error ? derniereErreur.message : String(derniereErreur)
    }`,
  );
}

function contexteTexte(contexte: ContexteBook): string {
  return `Métier : ${contexte.metierLabel}
Activité précise : ${contexte.activite}
Description du client : ${contexte.description?.trim() || "non fournie"}
Pays : ${contexte.paysLabel}
Devise : ${contexte.devise}
Prénom du client : ${contexte.prenom?.trim() || "non fourni"}

Sources disponibles (à utiliser en priorité) :
${sourcesEnTexte(contexte.sources)}`;
}

export async function genererChapitreBook(
  contexte: ContexteBook,
  numero: number,
): Promise<ChapitreLivre> {
  const chapitre = CHAPITRES_FIXES.find((c) => c.numero === numero);
  if (!chapitre) throw new Error(`Chapitre ${numero} inconnu.`);

  const prompt = `${contexteTexte(contexte)}

Rédige le chapitre ${numero} du livre stratégique : « ${chapitre.titre} ».
Objectif : ${chapitre.objectif}

Retourne un OBJET JSON strict avec exactement cette forme :
{
  "numero": ${numero},
  "titre": "${chapitre.titre}",
  "accroche": "2 à 3 phrases qui donnent envie de lire",
  "chiffres_cles": [
    {"valeur": "12 %", "libelle": "Ce que représente ce chiffre", "source": "Source précise", "annee": 2025}
  ],
  "sections": [
    {"sous_titre": "Titre court", "texte": "3 à 6 phrases concrètes, adaptées au pays et au métier."}
  ],
  "tableau": {
    "titre": "Titre du tableau",
    "colonnes": ["Colonne 1", "Colonne 2", "Colonne 3"],
    "lignes": [["Valeur", "Valeur", "Valeur"]]
  },
  "exemple_chiffre": "Un exemple de calcul ou de scénario chiffré, avec les hypothèses.",
  "checklist": ["Action concrète 1", "Action concrète 2"],
  "erreurs_a_eviter": ["Erreur 1", "Erreur 2"]
}

Contraintes :
- 3 à 5 sections.
- 2 à 4 chiffres clés maximum ; chaque chiffre DOIT avoir une source et une année.
- Si aucune source fiable : ne mets pas de chiffre dans chiffres_cles ; utilise « estimation » dans exemple_chiffre avec le calcul.
- Tableau : 3 colonnes maximum, 4 à 8 lignes.
- 4 à 8 éléments dans checklist et erreurs_a_eviter.
- Aucun HTML.`;

  return demanderJson(
    prompt,
    (valeur) => validerChapitre(valeur, numero),
    6500,
  );
}

export async function genererPromptsBook(contexte: ContexteBook): Promise<PromptBook[]> {
  const categories = "marketing, vente, finance, gestion, recrutement, juridique";
  const prompt = `${contexteTexte(contexte)}

Crée exactement 20 prompts prêts à copier pour ${contexte.metierLabel} en ${contexte.paysLabel}.
Répartis-les dans les catégories : ${categories}.
Chaque prompt doit être directement utilisable avec ChatGPT, Claude ou DeepSeek.

Retourne un OBJET JSON strict :
{
  "prompts": [
    {
      "categorie": "marketing",
      "titre": "Titre court",
      "objectif": "Ce que le prompt permet d'obtenir",
      "prompt": "Le prompt complet, avec des variables entre accolades.",
      "variables_a_remplacer": ["nom_client", "ville"],
      "exemple_de_resultat": "Un exemple court de résultat attendu."
    }
  ]
}

Contraintes :
- exactement 20 prompts ;
- au moins 2 prompts par catégorie ;
- chaque prompt contient des variables entre {accolades} ;
- aucun HTML, aucun chiffre inventé.`;

  return demanderJson(prompt, validerPrompts, 9000);
}

export async function genererSheetValeursBook(
  contexte: ContexteBook,
): Promise<SheetValeurs> {
  const prompt = `${contexteTexte(contexte)}

Tu prépares les VALEURS DE DÉPART d'un Google Sheet de gestion pour ${contexte.metierLabel}.
Les formules seront ajoutées par le code : ne calcule pas les totaux, ne renvoie que des valeurs numériques de départ.

Retourne un OBJET JSON strict :
{
  "budget_demarrage": [{"poste": "Matériel", "montant": 0, "note": "hypothèse"}],
  "couts_mensuels": [{"poste": "Loyer", "montant": 0, "note": "hypothèse"}],
  "prix": [{"produit": "Offre 1", "cout": 0, "prix": 0, "quantite": 0}],
  "ventes": [{"mois": "Mois 1", "ventes": 0, "clients": 0}]
}

Contraintes :
- montants dans la devise ${contexte.devise} ;
- 5 à 10 postes par liste ;
- les montants sont des estimations NUMÉRIQUES POSITIVES, jamais 0 : base-toi sur des fourchettes locales et écris « estimation — hypothèse » dans note ;
- 12 mois dans ventes.`;

  return demanderJson(
    prompt,
    (valeur) => {
      const objet = (valeur ?? {}) as Record<string, unknown>;
      const liste = (cle: string) => {
        const brut = Array.isArray(objet[cle]) ? objet[cle] as Array<Record<string, unknown>> : [];
        if (brut.length < 5) throw new Error(`Liste ${cle} trop courte.`);
        return brut;
      };
      return {
        budget_demarrage: liste("budget_demarrage").map((l) => ({
          poste: String(l.poste ?? "").trim(),
          montant: Number(l.montant ?? 0),
          note: l.note ? String(l.note) : undefined,
        })),
        couts_mensuels: liste("couts_mensuels").map((l) => ({
          poste: String(l.poste ?? "").trim(),
          montant: Number(l.montant ?? 0),
          note: l.note ? String(l.note) : undefined,
        })),
        prix: liste("prix").map((l) => ({
          produit: String(l.produit ?? "").trim(),
          cout: Number(l.cout ?? 0),
          prix: Number(l.prix ?? 0),
          quantite: Number(l.quantite ?? 0),
        })),
        ventes: liste("ventes").map((l) => ({
          mois: String(l.mois ?? "").trim(),
          ventes: Number(l.ventes ?? 0),
          clients: Number(l.clients ?? 0),
        })),
      };
    },
    6000,
  );
}

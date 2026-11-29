// ============================================================================
//  BOOK PDF — vrai PDF A4 (couverture, sommaire, chapitres, tableaux,
//  encadrés, checklists, numéros de page). Aucun HTML brut.
// ============================================================================

// @ts-ignore — pdf-lib est chargé depuis esm.sh (pas de node_modules Deno).
import { PDFDocument, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";
import type { ChapitreLivre, PlanLivre, PromptBook } from "./book-types.ts";

const LARGEUR = 595.28;
const HAUTEUR = 841.89;
const MARGE = 54;
const LARGEUR_UTILE = LARGEUR - MARGE * 2;

const NOIR = rgb(0.08, 0.1, 0.14);
const GRIS = rgb(0.38, 0.42, 0.48);
const OR = rgb(0.78, 0.58, 0.18);
const FOND = rgb(0.96, 0.94, 0.88);
const VERT = rgb(0.06, 0.45, 0.32);

function nettoyerPdf(texte: string): string {
  return String(texte ?? "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/≈/g, "~")
    .replace(/→/g, "->")
    .replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, "-")
    .replace(/…/g, "...")
    .replace(/€/g, "EUR")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/[≥]/g, ">=")
    .replace(/[≤]/g, "<=")
    .replace(/×/g, "x")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function couper(texte: string, police: any, taille: number, largeur: number): string[] {
  const mots = nettoyerPdf(texte).split(" ").filter(Boolean);
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of mots) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if (police.widthOfTextAtSize(essai, taille) <= largeur) {
      ligne = essai;
    } else {
      if (ligne) lignes.push(ligne);
      ligne = mot;
    }
  }
  if (ligne) lignes.push(ligne);
  return lignes.length ? lignes : [""];
}

class Redacteur {
  doc: any;
  page: any;
  police: any;
  gras: any;
  y = HAUTEUR - MARGE;
  numeroPage = 0;

  constructor(doc: any, police: any, gras: any) {
    this.doc = doc;
    this.police = police;
    this.gras = gras;
  }

  nouvellePage(avecNumero = true): void {
    this.page = this.doc.addPage([LARGEUR, HAUTEUR]);
    this.y = HAUTEUR - MARGE;
    this.numeroPage += 1;
    if (avecNumero && this.numeroPage > 1) this.pied();
  }

  pied(): void {
    const texte = `e-booklive · ${this.numeroPage}`;
    this.page.drawText(texte, {
      x: LARGEUR - MARGE - this.police.widthOfTextAtSize(texte, 8),
      y: 26,
      size: 8,
      font: this.police,
      color: GRIS,
    });
  }

  texte(
    valeur: string,
    options: { taille?: number; gras?: boolean; couleur?: any; interligne?: number; largeur?: number; espace?: number } = {},
  ): void {
    const taille = options.taille ?? 10.5;
    const police = options.gras ? this.gras : this.police;
    const largeur = options.largeur ?? LARGEUR_UTILE;
    const interligne = options.interligne ?? taille * 1.45;
    const lignes = couper(valeur, police, taille, largeur);
    for (const ligne of lignes) {
      this.assurer(interligne);
      this.page.drawText(ligne, {
        x: MARGE,
        y: this.y,
        size: taille,
        font: police,
        color: options.couleur ?? NOIR,
      });
      this.y -= interligne;
    }
    this.y -= options.espace ?? 0;
  }

  assurer(hauteur: number): void {
    if (this.y - hauteur < 46) {
      this.nouvellePage();
    }
  }

  titreChapitre(numero: number, titre: string): void {
    this.nouvellePage();
    this.page.drawRectangle({ x: 0, y: HAUTEUR - 8, width: LARGEUR, height: 8, color: OR });
    this.y -= 12;
    this.texte(`CHAPITRE ${numero}`, { taille: 9, gras: true, couleur: OR, espace: 4 });
    this.texte(titre, { taille: 24, gras: true, espace: 10 });
  }

  encadre(titre: string, lignes: string[]): void {
    const hauteur = 34 + lignes.reduce((total, l) => {
      return total + couper(l, this.police, 9, LARGEUR_UTILE - 28).length * 12;
    }, 0);
    this.assurer(hauteur + 12);
    this.page.drawRectangle({
      x: MARGE,
      y: this.y - hauteur + 10,
      width: LARGEUR_UTILE,
      height: hauteur,
      color: FOND,
      borderColor: OR,
      borderWidth: 0.7,
    });
    const ancien = this.y;
    this.y -= 8;
    this.texte(titre, { taille: 9.5, gras: true, couleur: OR, espace: 2 });
    for (const ligne of lignes) {
      this.texte(ligne, { taille: 9, interligne: 12 });
    }
    this.y = Math.min(this.y, ancien - hauteur) - 8;
  }

  tableau(titre: string, colonnes: string[], lignes: string[][]): void {
    if (!colonnes.length || !lignes.length) return;
    this.assurer(50);
    this.texte(titre, { taille: 10, gras: true, couleur: VERT, espace: 4 });
    const largeurCol = LARGEUR_UTILE / colonnes.length;
    const ligneHauteur = (valeurs: string[]) => {
      const hauteurs = valeurs.map((v) =>
        couper(v, this.police, 8, largeurCol - 8).length * 10
      );
      return Math.max(18, ...hauteurs) + 6;
    };

    const dessinerLigne = (valeurs: string[], fond: any, gras: boolean) => {
      const h = ligneHauteur(valeurs);
      this.assurer(h);
      this.page.drawRectangle({
        x: MARGE,
        y: this.y - h + 4,
        width: LARGEUR_UTILE,
        height: h,
        color: fond,
        borderColor: rgb(0.82, 0.8, 0.74),
        borderWidth: 0.4,
      });
      let x = MARGE + 4;
      for (let i = 0; i < colonnes.length; i++) {
        const police = gras ? this.gras : this.police;
        const lignesCellule = couper(valeurs[i] ?? "", police, 8, largeurCol - 8);
        let yy = this.y - 2;
        for (const l of lignesCellule) {
          this.page.drawText(l, {
            x,
            y: yy,
            size: 8,
            font: police,
            color: NOIR,
          });
          yy -= 10;
        }
        x += largeurCol;
      }
      this.y -= h;
    };

    dessinerLigne(colonnes, rgb(0.9, 0.86, 0.76), true);
    for (const ligne of lignes) dessinerLigne(ligne, rgb(1, 1, 1), false);
    this.y -= 10;
  }

  liste(titre: string, elements: string[], couleur = NOIR): void {
    if (!elements.length) return;
    this.assurer(36);
    this.texte(titre, { taille: 10, gras: true, couleur, espace: 4 });
    for (const element of elements) {
      this.texte(`• ${element}`, { taille: 9.5, interligne: 13 });
    }
    this.y -= 8;
  }
}

export interface MetaPdf {
  prenom: string | null;
  nomProjet: string;
  metierLabel: string;
  paysLabel: string;
  devise: string;
  date: string;
}

export async function construirePdfLivre(
  plan: PlanLivre,
  chapitres: ChapitreLivre[],
  meta: MetaPdf,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const r = new Redacteur(doc, police, gras);

  // Couverture
  r.nouvellePage(false);
  r.page.drawRectangle({ x: 0, y: 0, width: LARGEUR, height: HAUTEUR, color: rgb(0.03, 0.06, 0.12) });
  r.page.drawRectangle({ x: MARGE, y: HAUTEUR - 180, width: 66, height: 6, color: OR });
  r.page.drawText("e-booklive", { x: MARGE, y: HAUTEUR - 145, size: 16, font: gras, color: OR });
  r.y = HAUTEUR - 250;
  r.texte(plan.titre, { taille: 30, gras: true, couleur: rgb(1, 1, 1), interligne: 38 });
  r.y -= 8;
  r.texte(plan.sous_titre, { taille: 13, couleur: rgb(0.85, 0.86, 0.9), interligne: 19 });
  r.y -= 60;
  r.texte(`Préparé pour ${meta.prenom?.trim() || "vous"}`, {
    taille: 12,
    gras: true,
    couleur: OR,
    interligne: 18,
  });
  r.texte(`${meta.metierLabel} · ${meta.nomProjet}`, {
    taille: 10,
    couleur: rgb(0.8, 0.82, 0.86),
    interligne: 15,
  });
  r.texte(`${meta.paysLabel} · ${meta.devise} · ${meta.date}`, {
    taille: 9,
    couleur: rgb(0.65, 0.68, 0.74),
    interligne: 14,
  });
  r.page.drawText("Livre stratégique", {
    x: LARGEUR - MARGE - 100,
    y: 40,
    size: 9,
    font: police,
    color: rgb(0.65, 0.68, 0.74),
  });

  // Sommaire
  r.nouvellePage();
  r.texte("Sommaire", { taille: 24, gras: true, espace: 14 });
  for (const chapitre of plan.chapitres) {
    r.texte(`${chapitre.numero}.  ${chapitre.titre}`, { taille: 11, interligne: 18 });
  }
  r.y -= 10;
  r.texte(
    "Ce livre est un outil de travail. Les chiffres sans source fiable sont signalés comme estimations ; vérifiez toujours les données locales avant de décider.",
    { taille: 8.5, couleur: GRIS, interligne: 12 },
  );

  // Chapitres
  for (const chapitre of chapitres) {
    r.titreChapitre(chapitre.numero, chapitre.titre);
    if (chapitre.accroche) {
      r.texte(chapitre.accroche, { taille: 11, couleur: GRIS, interligne: 16, espace: 8 });
    }
    if (chapitre.chiffres_cles.length) {
      r.encadre(
        "Chiffres clés",
        chapitre.chiffres_cles.map((c) =>
          `${c.valeur} — ${c.libelle} (${c.source}, ${c.annee ?? "année non précisée"})`
        ),
      );
    }
    for (const section of chapitre.sections) {
      r.texte(section.sous_titre, { taille: 13, gras: true, couleur: VERT, espace: 4 });
      r.texte(section.texte, { taille: 10, interligne: 14.5, espace: 7 });
    }
    r.tableau(chapitre.tableau.titre, chapitre.tableau.colonnes, chapitre.tableau.lignes);
    if (chapitre.exemple_chiffre) {
      r.encadre("Exemple chiffré", [chapitre.exemple_chiffre]);
    }
    r.liste("Checklist", chapitre.checklist, VERT);
    r.liste("Erreurs à éviter", chapitre.erreurs_a_eviter, rgb(0.65, 0.2, 0.16));
  }

  return await doc.save();
}

export async function construirePdfPrompts(
  prompts: PromptBook[],
  meta: MetaPdf,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const r = new Redacteur(doc, police, gras);

  r.nouvellePage(false);
  r.page.drawRectangle({ x: 0, y: 0, width: LARGEUR, height: HAUTEUR, color: rgb(0.03, 0.06, 0.12) });
  r.y = HAUTEUR - 190;
  r.page.drawText("e-booklive", { x: MARGE, y: HAUTEUR - 145, size: 16, font: gras, color: OR });
  r.texte("20 prompts IA pour votre activité", {
    taille: 28,
    gras: true,
    couleur: rgb(1, 1, 1),
    interligne: 34,
  });
  r.y -= 12;
  r.texte(`${meta.metierLabel} · ${meta.paysLabel}`, {
    taille: 13,
    couleur: rgb(0.82, 0.84, 0.88),
    interligne: 18,
  });
  r.texte(`Préparé pour ${meta.prenom?.trim() || "vous"} — ${meta.date}`, {
    taille: 10,
    couleur: OR,
    interligne: 16,
  });

  r.nouvellePage();
  r.texte("Mode d'emploi", { taille: 22, gras: true, espace: 10 });
  r.texte(
    "Copiez chaque prompt dans ChatGPT, Claude ou DeepSeek. Remplacez les variables entre accolades par vos informations réelles. Vérifiez toujours les résultats avant de les utiliser.",
    { taille: 10.5, interligne: 16 },
  );
  r.nouvellePage();

  for (const prompt of prompts) {
    r.assurer(90);
    r.texte(prompt.titre, { taille: 14, gras: true, couleur: VERT, espace: 3 });
    r.texte(`${prompt.categorie.toUpperCase()} · ${prompt.objectif}`, {
      taille: 8.5,
      couleur: GRIS,
      interligne: 12,
      espace: 4,
    });
    r.encadre("Prompt à copier", [prompt.prompt]);
    if (prompt.variables_a_remplacer.length) {
      r.texte(`Variables : ${prompt.variables_a_remplacer.join(", ")}`, {
        taille: 8,
        couleur: GRIS,
        interligne: 11,
      });
    }
    if (prompt.exemple_de_resultat) {
      r.texte(`Exemple de résultat : ${prompt.exemple_de_resultat}`, {
        taille: 8.5,
        couleur: GRIS,
        interligne: 12,
      });
    }
    r.y -= 10;
  }

  return await doc.save();
}

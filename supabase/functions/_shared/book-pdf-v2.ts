// ============================================================================
//  BOOK PDF V2 — livre 22 pages + pack prompts/scripts.
// ============================================================================

// @ts-ignore
import { PDFDocument, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";
import type { PageBook, PackPrompts, ProfilBook } from "./book-types.ts";

const L = 595.28;
const H = 841.89;
const M = 48;
const UTILE = L - M * 2;
const NOIR = rgb(0.08, 0.1, 0.14);
const GRIS = rgb(0.38, 0.42, 0.48);
const OR = rgb(0.78, 0.58, 0.18);
const VERT = rgb(0.05, 0.43, 0.3);
const FOND = rgb(0.96, 0.94, 0.88);

function ascii(texte: string): string {
  return String(texte ?? "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/≈/g, "~").replace(/→/g, "->").replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/•/g, "-")
    .replace(/…/g, "...").replace(/€/g, "EUR").replace(/œ/g, "oe").replace(/Œ/g, "OE")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ").trim();
}

function lignes(texte: string, police: any, taille: number, largeur: number): string[] {
  const mots = ascii(texte).split(" ").filter(Boolean);
  const sortie: string[] = [];
  let ligne = "";
  for (const mot of mots) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if (police.widthOfTextAtSize(essai, taille) <= largeur) ligne = essai;
    else {
      if (ligne) sortie.push(ligne);
      ligne = mot;
    }
  }
  if (ligne) sortie.push(ligne);
  return sortie.length ? sortie : [""];
}

class PdfBook {
  doc: any;
  page: any;
  police: any;
  gras: any;
  y = H - M;

  constructor(doc: any, police: any, gras: any) {
    this.doc = doc;
    this.police = police;
    this.gras = gras;
  }

  pageNue(numero: number): void {
    this.page = this.doc.addPage([L, H]);
    this.y = H - M;
    if (numero > 1) {
      const t = `e-booklive · ${numero}`;
      this.page.drawText(t, {
        x: L - M - this.police.widthOfTextAtSize(t, 8),
        y: 24,
        size: 8,
        font: this.police,
        color: GRIS,
      });
    }
  }

  texte(
    valeur: string,
    o: { taille?: number; gras?: boolean; couleur?: any; interligne?: number; largeur?: number; espace?: number; maxLignes?: number } = {},
  ): void {
    const taille = o.taille ?? 9.5;
    const police = o.gras ? this.gras : this.police;
    const interligne = o.interligne ?? taille * 1.35;
    const max = o.maxLignes ?? 999;
    const ls = lignes(valeur, police, taille, o.largeur ?? UTILE).slice(0, max);
    for (const ligne of ls) {
      if (this.y < 38) break;
      this.page.drawText(ligne, {
        x: M,
        y: this.y,
        size: taille,
        font: police,
        color: o.couleur ?? NOIR,
      });
      this.y -= interligne;
    }
    this.y -= o.espace ?? 0;
  }

  encadre(titre: string, contenu: string): void {
    this.y -= 4;
    const ls = lignes(contenu, this.police, 8.5, UTILE - 20);
    const hauteur = 24 + ls.length * 11;
    if (this.y - hauteur < 30) return;
    this.page.drawRectangle({
      x: M,
      y: this.y - hauteur + 6,
      width: UTILE,
      height: hauteur,
      color: FOND,
      borderColor: OR,
      borderWidth: 0.7,
    });
    this.page.drawText(ascii(titre), { x: M + 8, y: this.y - 10, size: 8.5, font: this.gras, color: OR });
    let yy = this.y - 23;
    for (const ligne of ls) {
      this.page.drawText(ligne, { x: M + 8, y: yy, size: 8.5, font: this.police, color: NOIR });
      yy -= 11;
    }
    this.y -= hauteur + 5;
  }

  tableau(page: PageBook): void {
    if (!page.tableau.colonnes.length || !page.tableau.lignes.length) return;
    this.texte(page.tableau.titre, { taille: 9, gras: true, couleur: VERT, espace: 2 });
    const largeur = UTILE / page.tableau.colonnes.length;
    for (const [index, ligne] of [page.tableau.colonnes, ...page.tableau.lignes].entries()) {
      if (this.y < 40) break;
      const cellules = ligne.map((v) => lignes(v, index === 0 ? this.gras : this.police, 7.5, largeur - 6)[0] ?? "");
      const h = 16;
      this.page.drawRectangle({
        x: M,
        y: this.y - h + 4,
        width: UTILE,
        height: h,
        color: index === 0 ? rgb(0.9, 0.86, 0.76) : rgb(1, 1, 1),
        borderColor: rgb(0.82, 0.8, 0.74),
        borderWidth: 0.4,
      });
      let x = M + 3;
      for (const cellule of cellules) {
        this.page.drawText(ascii(cellule), {
          x,
          y: this.y - 8,
          size: 7.5,
          font: index === 0 ? this.gras : this.police,
          color: NOIR,
        });
        x += largeur;
      }
      this.y -= h;
    }
    this.y -= 6;
  }
}

export interface MetaBookV2 {
  prenom: string | null;
  nomProjet: string;
  metierLabel: string;
  paysLabel: string;
  devise: string;
  whatsapp: string;
  siteUrl?: string | null;
  sheetUrl?: string | null;
  date: string;
}

export async function construirePdfLivreV2(
  pages: PageBook[],
  profil: ProfilBook,
  meta: MetaBookV2,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const r = new PdfBook(doc, police, gras);

  // Couverture
  r.pageNue(1);
  r.page.drawRectangle({ x: 0, y: 0, width: L, height: H, color: rgb(0.03, 0.06, 0.12) });
  r.page.drawRectangle({ x: M, y: H - 165, width: 66, height: 6, color: OR });
  r.page.drawText("e-booklive", { x: M, y: H - 135, size: 16, font: gras, color: OR });
  const titreLivre = profil.cas_client === "activite_existante"
    ? "Le Livre de Développement"
    : "Le Livre Stratégique";
  r.y = H - 235;
  r.texte(titreLivre, { taille: 31, gras: true, couleur: rgb(1, 1, 1), interligne: 36 });
  r.y -= 6;
  r.texte(`22 pages pour ${profil.nom_activite}`, { taille: 15, couleur: rgb(0.9, 0.9, 0.94), interligne: 20 });
  r.y -= 35;
  r.texte(`Préparé pour ${meta.prenom?.trim() || "vous"}`, { taille: 12, gras: true, couleur: OR, interligne: 18 });
  r.texte(`${profil.pays_ville} · ${meta.devise} · ${meta.date}`, { taille: 9, couleur: rgb(0.7, 0.72, 0.78), interligne: 14 });

  const triees = [...pages].sort((a, b) => a.numero - b.numero).slice(0, 22);
  for (const page of triees) {
    if (page.numero === 1) continue;
    r.pageNue(page.numero);
    r.page.drawRectangle({ x: 0, y: H - 7, width: L, height: 7, color: OR });
    r.texte(`PAGE ${page.numero} / 22`, { taille: 7.5, gras: true, couleur: OR, espace: 2 });
    r.texte(page.titre, { taille: 19, gras: true, espace: 5 });
    if (page.accroche) r.texte(page.accroche, { taille: 9.5, couleur: GRIS, interligne: 13, espace: 4 });

    if (page.chiffres.length) {
      r.encadre(
        "Chiffres clés",
        page.chiffres.map((c) => `${c.valeur} — ${c.nature} : ${c.logique_ou_source}`).join(" · "),
      );
    }
    for (const p of page.paragraphes.slice(0, 3)) {
      r.texte(p, { taille: 8.7, interligne: 12, espace: 4, maxLignes: 7 });
    }
    if (page.a_retenir) r.encadre("À retenir", page.a_retenir);
    if (page.tableau.colonnes.length) r.tableau(page);
    if (page.checklist.length) {
      r.texte("Checklist", { taille: 8.8, gras: true, couleur: VERT, espace: 2 });
      for (const item of page.checklist.slice(0, 5)) {
        r.texte(`- ${item}`, { taille: 8.2, interligne: 10.5, maxLignes: 2 });
      }
      r.y -= 3;
    }
    if (page.modele_a_copier) r.encadre("Modèle à copier", page.modele_a_copier);
    if (page.schema_entonnoir.length) {
      r.texte(
        `Entonnoir : ${page.schema_entonnoir.join(" → ")}`,
        { taille: 8.2, couleur: VERT, interligne: 11 },
      );
    }
    if (page.numero === 22) {
      r.encadre(
        "Passer à l'action",
        "1. Vérifiez votre numéro WhatsApp et vos offres. 2. Publiez votre première offre sur vos réseaux. " +
          "3. Utilisez les prompts fournis pour vendre et relancer. Vos liens restent disponibles dans votre espace.",
      );
    }
  }

  return await doc.save();
}

export async function construirePdfPackV2(
  pack: PackPrompts,
  meta: MetaBookV2,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const police = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const r = new PdfBook(doc, police, gras);

  r.pageNue(1);
  r.page.drawRectangle({ x: 0, y: 0, width: L, height: H, color: rgb(0.03, 0.06, 0.12) });
  r.page.drawText("e-booklive", { x: M, y: H - 130, size: 16, font: gras, color: OR });
  r.y = H - 220;
  r.texte("15 prompts IA + 10 scripts WhatsApp", { taille: 24, gras: true, couleur: rgb(1, 1, 1), interligne: 30 });
  r.y -= 10;
  r.texte(`${meta.metierLabel} · ${meta.paysLabel}`, { taille: 12, couleur: rgb(0.83, 0.84, 0.88) });
  r.texte(`Préparé pour ${meta.prenom?.trim() || "vous"}`, { taille: 10, couleur: OR });

  r.pageNue(2);
  r.texte("Prompts IA", { taille: 22, gras: true, espace: 8 });
  r.texte("Copiez chaque prompt dans ChatGPT, Claude ou DeepSeek. Remplacez uniquement [PRÉNOM_CLIENT], [PRIX] et [DATE].", {
    taille: 8.8,
    couleur: GRIS,
    interligne: 12,
    espace: 8,
  });
  for (const [index, prompt] of pack.prompts_ia.entries()) {
    if (r.y < 120) r.pageNue(0);
    r.texte(`${index + 1}. ${prompt.titre}`, { taille: 10.5, gras: true, couleur: VERT, maxLignes: 2 });
    r.texte(prompt.objectif, { taille: 8, couleur: GRIS, interligne: 10.5, maxLignes: 2 });
    r.encadre("Prompt", prompt.prompt_pret_a_copier);
  }

  r.pageNue(3);
  r.texte("Scripts WhatsApp", { taille: 22, gras: true, espace: 8 });
  for (const [index, script] of pack.scripts_whatsapp.entries()) {
    if (r.y < 120) r.pageNue(0);
    r.texte(`${index + 1}. ${script.situation}`, { taille: 10.5, gras: true, couleur: VERT, maxLignes: 2 });
    r.encadre("Message", script.message_pret_a_envoyer);
  }

  return await doc.save();
}

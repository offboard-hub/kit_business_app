// ============================================================================
//  BOOK SHEET — classeur Excel multi-onglets avec formules fonctionnelles.
//  Les valeurs de départ viennent de l'IA ; les formules sont écrites ici.
//  Le lien Google Sheets officiel est lu dans sheet_links (admin).
// ============================================================================

// @ts-ignore — SheetJS est chargé depuis esm.sh.
import * as XLSX from "https://esm.sh/xlsx@0.18.5";
import type { SheetValeurs } from "./book-types.ts";

const ENTETES = {
  budget: ["Poste", "Montant", "Note"],
  couts: ["Poste", "Montant mensuel", "Note"],
  prix: ["Produit", "Coût unitaire", "Prix de vente", "Quantité", "Marge unitaire", "Marge %"],
  ventes: ["Mois", "Ventes", "Clients", "Panier moyen"],
  tresorerie: ["Mois", "Encaissements", "Décaissements", "Solde"],
  dashboard: ["Indicateur", "Valeur"],
};

type Cellule = string | number | { f: string };

/** Évite les problèmes d'encodage XLSX/Sheets sur les accents. */
function asciiTexte(valeur: string): string {
  return valeur
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/€/g, "EUR")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function asciiCellule(cellule: Cellule): Cellule {
  return typeof cellule === "string" ? asciiTexte(cellule) : cellule;
}

function feuille(donnees: Cellule[][], largeurs: number[]) {
  const propres = donnees.map((ligne) => ligne.map(asciiCellule));
  const ws = XLSX.utils.aoa_to_sheet(propres as unknown[][]);
  ws["!cols"] = largeurs.map((wch) => ({ wch }));
  return ws;
}

function nomFeuille(nom: string): string {
  return asciiTexte(nom).slice(0, 31);
}

export function construireXlsxSheet(
  valeurs: SheetValeurs,
  devise: string,
): Uint8Array {
  const wb = XLSX.utils.book_new();

  const budget: Cellule[][] = [
    [`Budget de démarrage (${devise})`],
    ENTETES.budget,
    ...valeurs.budget_demarrage.map((l) => [l.poste, l.montant, l.note ?? ""]),
    ["TOTAL", { f: `SUM(B3:B${valeurs.budget_demarrage.length + 2})` }, ""],
  ];
  XLSX.utils.book_append_sheet(wb, feuille(budget, [30, 18, 36]), nomFeuille("Budget de démarrage"));

  const couts: Cellule[][] = [
    [`Coûts mensuels (${devise})`],
    ENTETES.couts,
    ...valeurs.couts_mensuels.map((l) => [l.poste, l.montant, l.note ?? ""]),
    ["TOTAL MENSUEL", { f: `SUM(B3:B${valeurs.couts_mensuels.length + 2})` }, ""],
  ];
  XLSX.utils.book_append_sheet(wb, feuille(couts, [30, 18, 36]), nomFeuille("Coûts mensuels"));

  const prix: Cellule[][] = [
    [`Prix et marges (${devise})`],
    ENTETES.prix,
    ...valeurs.prix.map((l, i) => {
      const ligne = i + 3;
      return [
        l.produit,
        l.cout,
        l.prix,
        l.quantite,
        { f: `C${ligne}-B${ligne}` },
        { f: `IF(C${ligne}=0,0,(C${ligne}-B${ligne})/C${ligne})` },
      ];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, feuille(prix, [28, 16, 16, 12, 16, 12]), nomFeuille("Prix et marges"));

  const ventes: Cellule[][] = [
    [`Suivi des ventes (${devise})`],
    ENTETES.ventes,
    ...valeurs.ventes.map((l, i) => [
      l.mois,
      l.ventes,
      l.clients,
      { f: `IF(C${i + 3}=0,0,B${i + 3}/C${i + 3})` },
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, feuille(ventes, [16, 16, 12, 16]), nomFeuille("Suivi des ventes"));

  const tresorerie: Cellule[][] = [
    [`Trésorerie (${devise})`],
    ENTETES.tresorerie,
    ...valeurs.ventes.map((l, i) => {
      const ligne = i + 3;
      return [
        l.mois,
        { f: `'Suivi des ventes'!B${ligne}` },
        { f: `'Coûts mensuels'!B${Math.min(i + 3, valeurs.couts_mensuels.length + 2)}` },
        { f: `B${ligne}-C${ligne}+IF(ROW()=3,0,D${ligne - 1})` },
      ];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, feuille(tresorerie, [16, 18, 18, 16]), nomFeuille("Trésorerie"));

  const dashboard: Cellule[][] = [
    [`Tableau de bord (${devise})`],
    ENTETES.dashboard,
    ["Chiffre d'affaires", { f: `SUM('Suivi des ventes'!B3:B14)` }],
    ["Charges mensuelles", { f: `'Coûts mensuels'!B${valeurs.couts_mensuels.length + 3}` }],
    ["Trésorerie finale", { f: `'Trésorerie'!D14` }],
    ["Marge moyenne", { f: `AVERAGE('Prix et marges'!F3:F${valeurs.prix.length + 2})` }],
  ];
  XLSX.utils.book_append_sheet(wb, feuille(dashboard, [32, 20]), nomFeuille("Tableau de bord"));

  const sortie = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  return new Uint8Array(sortie);
}

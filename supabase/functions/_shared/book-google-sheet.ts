// ============================================================================
//  GOOGLE SHEET — création d'une copie réelle via service account.
//  Si Google n'est pas configuré, l'appelant retombe sur le fichier XLSX.
// ============================================================================

import type { SheetValeurs } from "./book-types.ts";

interface IdentifiantsGoogle {
  client_email: string;
  private_key: string;
}

function base64url(octets: Uint8Array | string): string {
  const brut = typeof octets === "string" ? new TextEncoder().encode(octets) : octets;
  let binaire = "";
  for (const octet of brut) binaire += String.fromCharCode(octet);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64Bytes(valeur: string): Uint8Array {
  const binaire = atob(valeur);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets;
}

export async function jetonGoogle(): Promise<string> {
  // Priorité au compte utilisateur OAuth : il possède un quota Drive,
  // contrairement au service account.
  const clientId = (Deno.env.get("GOOGLE_OAUTH_CLIENT_ID") ?? Deno.env.get("GOOGLE_CLIENT_ID") ?? "").trim();
  const clientSecret = (Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET") ??
    Deno.env.get("GOOGLE_CLIENT_SECRET") ??
    Deno.env.get("GOOGLE_CIENT_SECRET") ??
    "").trim();
  const refreshToken = (Deno.env.get("GOOGLE_OAUTH_REFRESH_TOKEN") ??
    Deno.env.get("GOOGLE_REFRESH_TOKEN") ??
    "").trim();

  if (clientId && clientSecret && refreshToken) {
    const reponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const donnees = await reponse.json() as Record<string, unknown>;
    if (!reponse.ok || !donnees.access_token) {
      throw new Error(
        `Google OAuth utilisateur : HTTP ${reponse.status} — ` +
          `${String(donnees.error ?? "inconnu")} : ` +
          `${String(donnees.error_description ?? "pas de détail")}`,
      );
    }
    return String(donnees.access_token);
  }

  const brut = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? "";
  if (!brut.trim()) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON absent.");
  const identifiants = JSON.parse(brut) as IdentifiantsGoogle;
  if (!identifiants.client_email || !identifiants.private_key) {
    throw new Error("Service account Google incomplet.");
  }

  const pem = identifiants.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const cle = await crypto.subtle.importKey(
    "pkcs8",
    base64Bytes(pem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const maintenant = Math.floor(Date.now() / 1000);
  const entete = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const charge = base64url(JSON.stringify({
    iss: identifiants.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive",
    aud: "https://oauth2.googleapis.com/token",
    iat: maintenant,
    exp: maintenant + 3600,
  }));
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      cle,
      new TextEncoder().encode(`${entete}.${charge}`),
    ),
  );

  const reponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${entete}.${charge}.${base64url(signature)}`,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const donnees = await reponse.json() as Record<string, unknown>;
  if (!reponse.ok || !donnees.access_token) {
    throw new Error(`Google OAuth : ${String(donnees.error_description ?? donnees.error ?? reponse.status)}`);
  }
  return String(donnees.access_token);
}

function valeurCellule(valeur: string | number | { f: string }): string | number {
  if (typeof valeur === "object" && "f" in valeur) return `=${valeur.f}`;
  return valeur;
}

function donneesFeuilles(valeurs: SheetValeurs, devise: string) {
  const budget: Array<Array<string | number>> = [
    [`Budget de démarrage (${devise})`],
    ["Poste", "Montant", "Note"],
    ...valeurs.budget_demarrage.map((l) => [l.poste, l.montant, l.note ?? ""]),
    ["TOTAL", `=SUM(B3:B${valeurs.budget_demarrage.length + 2})`, ""],
  ];
  const couts: Array<Array<string | number>> = [
    [`Coûts mensuels (${devise})`],
    ["Poste", "Montant mensuel", "Note"],
    ...valeurs.couts_mensuels.map((l) => [l.poste, l.montant, l.note ?? ""]),
    ["TOTAL MENSUEL", `=SUM(B3:B${valeurs.couts_mensuels.length + 2})`, ""],
  ];
  const prix: Array<Array<string | number>> = [
    [`Prix et marges (${devise})`],
    ["Produit", "Coût unitaire", "Prix de vente", "Quantité", "Marge unitaire", "Marge %"],
    ...valeurs.prix.map((l, i) => {
      const ligne = i + 3;
      return [
        l.produit, l.cout, l.prix, l.quantite,
        `=C${ligne}-B${ligne}`,
        `=IF(C${ligne}=0;0;(C${ligne}-B${ligne})/C${ligne})`,
      ];
    }),
  ];
  const ventes: Array<Array<string | number>> = [
    [`Suivi des ventes (${devise})`],
    ["Mois", "Ventes", "Clients", "Panier moyen"],
    ...valeurs.ventes.map((l, i) => [
      l.mois, l.ventes, l.clients,
      `=IF(C${i + 3}=0;0;B${i + 3}/C${i + 3})`,
    ]),
  ];
  const tresorerie: Array<Array<string | number>> = [
    [`Trésorerie (${devise})`],
    ["Mois", "Encaissements", "Décaissements", "Solde"],
    ...valeurs.ventes.map((l, i) => {
      const ligne = i + 3;
      return [
        l.mois,
        `='Suivi des ventes'!B${ligne}`,
        `='Coûts mensuels'!B${Math.min(i + 3, valeurs.couts_mensuels.length + 2)}`,
        `=B${ligne}-C${ligne}+IF(ROW()=3;0;D${ligne - 1})`,
      ];
    }),
  ];
  const dashboard: Array<Array<string | number>> = [
    [`Tableau de bord (${devise})`],
    ["Indicateur", "Valeur"],
    ["Chiffre d'affaires", "=SUM('Suivi des ventes'!B3:B14)"],
    ["Charges mensuelles", `='Coûts mensuels'!B${valeurs.couts_mensuels.length + 3}`],
    ["Trésorerie finale", "='Trésorerie'!D14"],
    ["Marge moyenne", `=AVERAGE('Prix et marges'!F3:F${valeurs.prix.length + 2})`],
  ];
  return { budget, couts, prix, ventes, tresorerie, dashboard };
}

export interface FeuilleGoogle {
  id: string;
  url: string;
  copieUrl: string;
}

export async function creerFeuilleGoogle(
  valeurs: SheetValeurs,
  devise: string,
  titre: string,
): Promise<FeuilleGoogle> {
  const jeton = await jetonGoogle();
  const entetes = {
    Authorization: `Bearer ${jeton}`,
    "Content-Type": "application/json",
  };

  const noms = [
    "Budget de démarrage",
    "Coûts mensuels",
    "Prix et marges",
    "Suivi des ventes",
    "Trésorerie",
    "Tableau de bord",
  ];

  // Création via Drive API : plus fiable qu'un create Sheets dans le Drive
  // racine du service account. Un dossier partagé peut être imposé.
  const metadonnees: Record<string, unknown> = {
    name: titre,
    mimeType: "application/vnd.google-apps.spreadsheet",
  };
  const dossier = (Deno.env.get("GOOGLE_DRIVE_FOLDER_ID") ?? "").trim();
  if (dossier) metadonnees.parents = [dossier];

  const creation = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true",
    {
      method: "POST",
      headers: entetes,
      body: JSON.stringify(metadonnees),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const feuille = await creation.json() as Record<string, unknown>;
  if (!creation.ok) {
    const erreurGoogle = (feuille.error ?? {}) as Record<string, unknown>;
    throw new Error(
      `Google Drive : HTTP ${creation.status} — ${String(erreurGoogle.message ?? "erreur inconnue")}`,
    );
  }
  const id = String(feuille.id ?? "");
  if (!id) throw new Error("Google Drive n'a pas renvoyé d'identifiant.");

  // Le classeur Drive contient une feuille par défaut : la renommer puis
  // ajouter les cinq autres onglets.
  const structure = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, {
    method: "POST",
    headers: entetes,
    body: JSON.stringify({
      requests: [
        {
          updateSpreadsheetProperties: {
            properties: { locale: "fr_FR", timeZone: "Africa/Casablanca" },
            fields: "locale,timeZone",
          },
        },
        {
          updateSheetProperties: {
            properties: { sheetId: 0, title: noms[0] },
            fields: "title",
          },
        },
        ...noms.slice(1).map((nom) => ({
          addSheet: { properties: { title: nom } },
        })),
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!structure.ok) {
    const detail = await structure.text();
    throw new Error(`Google Sheets structure : ${detail.slice(0, 300)}`);
  }

  const onglets = donneesFeuilles(valeurs, devise);
  const data = [
    ["Budget de démarrage", onglets.budget],
    ["Coûts mensuels", onglets.couts],
    ["Prix et marges", onglets.prix],
    ["Suivi des ventes", onglets.ventes],
    ["Trésorerie", onglets.tresorerie],
    ["Tableau de bord", onglets.dashboard],
  ].map(([nom, lignes]) => ({
    range: `'${nom}'!A1`,
    values: (lignes as Array<Array<string | number>>).map((ligne) => ligne.map(valeurCellule)),
  }));

  const maj = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, {
    method: "POST",
    headers: entetes,
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!maj.ok) {
    const detail = await maj.text();
    throw new Error(`Google Sheets valeurs : ${detail.slice(0, 200)}`);
  }

  await fetch(`https://www.googleapis.com/drive/v3/files/${id}/permissions`, {
    method: "POST",
    headers: entetes,
    body: JSON.stringify({ role: "reader", type: "anyone" }),
    signal: AbortSignal.timeout(30_000),
  });

  // Graphiques : ventes par mois + trésorerie, ancrés sur le dashboard.
  try {
    const meta = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=sheets(properties(sheetId,title))`,
      { headers: { Authorization: `Bearer ${jeton}` }, signal: AbortSignal.timeout(30_000) },
    );
    const structure = await meta.json() as Record<string, unknown>;
    const feuilles = Array.isArray(structure.sheets)
      ? structure.sheets as Array<Record<string, unknown>>
      : [];
    const ids = new Map<string, number>();
    for (const f of feuilles) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      ids.set(String(p.title ?? ""), Number(p.sheetId ?? 0));
    }
    const dashboardId = ids.get("Tableau de bord") ?? 5;
    const ventesId = ids.get("Suivi des ventes") ?? 3;
    const tresorerieId = ids.get("Trésorerie") ?? 4;

    const graphique = (
      titre: string,
      sheetId: number,
      colonneValeur: number,
      ancreLigne: number,
    ) => ({
      addChart: {
        chart: {
          spec: {
            title: titre,
            basicChart: {
              chartType: "COLUMN",
              legendPosition: "BOTTOM_LEGEND",
              axis: [
                { position: "BOTTOM_AXIS", title: "Mois" },
                { position: "LEFT_AXIS", title: devise },
              ],
              domains: [{
                domain: {
                  sourceRange: {
                    sources: [{
                      sheetId,
                      startRowIndex: 1,
                      endRowIndex: 13,
                      startColumnIndex: 0,
                      endColumnIndex: 1,
                    }],
                  },
                },
              }],
              series: [{
                series: {
                  sourceRange: {
                    sources: [{
                      sheetId,
                      startRowIndex: 1,
                      endRowIndex: 13,
                      startColumnIndex: colonneValeur,
                      endColumnIndex: colonneValeur + 1,
                    }],
                  },
                },
                targetAxis: "LEFT_AXIS",
              }],
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: dashboardId, rowIndex: ancreLigne, columnIndex: 0 },
              widthPixels: 620,
              heightPixels: 260,
            },
          },
        },
      },
    });

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, {
      method: "POST",
      headers: entetes,
      body: JSON.stringify({
        requests: [
          graphique("Ventes par mois", ventesId, 1, 8),
          graphique("Trésorerie — solde", tresorerieId, 3, 22),
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (erreurGraphiques) {
    console.warn("Google Sheets : graphiques non ajoutés", erreurGraphiques);
  }

  return {
    id,
    url: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    copieUrl: `https://docs.google.com/spreadsheets/d/${id}/copy`,
  };
}

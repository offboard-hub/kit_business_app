// ============================================================================
//  cv-africa — génère un CV professionnel (Gemini) et l'envoie par email
//  via Resend avec le PDF en pièce jointe.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "npm:pdf-lib@1.17.1";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { appelOpenRouter } from "../_shared/ia.ts";

interface CorpsCv {
  prenom?: string;
  nom?: string;
  email?: string;
  telephone?: string;
  ville?: string;
  poste?: string;
  formation?: string;
  experiences?: string;
  parcours?: string;
  photo_base64?: string;
  competences?: string;
  langues?: string;
  qualites?: string;
  template?: string;
  offre?: string;
  envoyer?: boolean;
}

interface QuestionEntretien {
  question: string;
  reponse: string;
}

interface ContenuCv {
  profil: string;
  experiences: string[];
  competences: string[];
  qualites: string[];
  lettre: string;
  entretien: QuestionEntretien[];
}

const MODELES: Record<string, { accent: [number, number, number]; fond: [number, number, number] }> = {
  moderne: { accent: [0.12, 0.55, 0.45], fond: [0.95, 0.98, 0.97] },
  classique: { accent: [0.10, 0.20, 0.38], fond: [0.97, 0.97, 0.98] },
  creatif: { accent: [0.55, 0.24, 0.35], fond: [0.99, 0.96, 0.95] },
};

function nettoyer(valeur: unknown, max = 1200): string {
  return String(valeur ?? "").trim().slice(0, max);
}

function emailValide(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function base64(bytes: Uint8Array): string {
  let texte = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    texte += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(texte);
}

async function genererContenu(corps: CorpsCv): Promise<{ contenu: ContenuCv; moteur: "deepseek" | "openrouter" | "gemini" | "local" }> {
  const cle = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  const modele = Deno.env.get("GEMINI_CV_MODEL") ?? "gemini-3.5-flash";
  const offre = corps.offre === "pack" ? "pack" : corps.offre === "cv_lettre" ? "cv_lettre" : "cv";
  const avecLettre = offre !== "cv";
  const avecEntretien = offre === "pack";
  const prompt = `Tu es un coach carrière francophone spécialisé dans les CV de jeunes diplômés d'Afrique francophone.
À partir des informations ci-dessous, rédige un CV professionnel, honnête et convaincant. N'invente aucune expérience, aucun diplôme, aucune entreprise.

INFORMATIONS :
Prénom : ${corps.prenom}
Nom : ${corps.nom}
Poste visé : ${corps.poste}
Ville : ${corps.ville}
Formation : ${corps.formation}
Expériences / projets : ${corps.experiences}
Parcours & motivations : ${corps.parcours}
Compétences : ${corps.competences}
Langues : ${corps.langues}
Qualités : ${corps.qualites}

${avecLettre ? "Rédige aussi une lettre de motivation courte et personnalisée." : "Laisse le champ lettre vide."}
${avecEntretien ? "Ajoute 5 questions probables d'entretien avec une réponse conseillée concise pour chaque question." : "Laisse le champ entretien vide."}

EXIGENCES DE PERTINENCE :
- Chaque expérience doit reprendre une information fournie (entreprise, stage, projet, bénévolat) et être reformulée avec un verbe d'action et, si fourni, un résultat chiffré.
- Ne crée aucune expérience, entreprise, diplôme ou chiffre absent du formulaire. N'utilise pas de formules creuses ("motivé", "dynamique", "rigoureux") sans preuve dans les expériences.
- Le profil doit relier la formation, les expériences et le poste visé ; la lettre doit être personnalisée pour ce poste et cette ville.
- Les compétences doivent être utiles au poste visé, pas une liste générique.

Réponds uniquement par un JSON valide :
{
  "profil": "3 à 4 phrases de profil professionnel",
  "experiences": ["3 à 5 puces de réalisations concrètes, avec verbes d'action"],
  "competences": ["5 à 7 compétences courtes"],
  "qualites": ["3 qualités professionnelles"],
  "lettre": "3 à 4 phrases de lettre de motivation"${avecEntretien ? ',\n  "entretien": [{"question": "question", "reponse": "réponse conseillée"}]' : ",\n  \"entretien\": []"}
}`;

  // 1) OpenRouter en priorité (modèle CV dédié), DeepSeek direct en secours.
  // OpenRouter (CV)
  try {
    const cleOR = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
    if (cleOR) {
      const texteOR = await appelOpenRouter(prompt, { json: true, temperature: 0.45, maxTokens: 3000, tache: "cv" });
      const jsonOR = texteOR.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const contenuOR = JSON.parse(jsonOR) as ContenuCv;
      if (contenuOR.profil && Array.isArray(contenuOR.experiences)) {
        return {
          contenu: {
            profil: String(contenuOR.profil).slice(0, 900),
            experiences: contenuOR.experiences.slice(0, 6).map((x) => String(x).slice(0, 240)),
            competences: (contenuOR.competences ?? []).slice(0, 8).map((x) => String(x).slice(0, 80)),
            qualites: (contenuOR.qualites ?? []).slice(0, 4).map((x) => String(x).slice(0, 80)),
            lettre: avecLettre ? String(contenuOR.lettre ?? "").slice(0, 1400) : "",
            entretien: avecEntretien && Array.isArray(contenuOR.entretien)
              ? contenuOR.entretien.slice(0, 5).map((q) => ({ question: String(q.question ?? "").slice(0, 180), reponse: String(q.reponse ?? "").slice(0, 500) })).filter((q) => q.question)
              : [],
          },
          moteur: "openrouter",
        };
      }
    }
  } catch (erreurOpenRouter) {
    console.error("CV OpenRouter indisponible, bascule DeepSeek :", erreurOpenRouter);
  }


  // 2) DeepSeek en secours (si OpenRouter ne répond pas / réponse vide).
  const cleDeepSeek = Deno.env.get("DEEPSEEK_API_KEY");
  if (cleDeepSeek) {
    try {
      const reponse = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cleDeepSeek}`,
        },
        body: JSON.stringify({
          model: Deno.env.get("DEEPSEEK_CV_MODEL") ?? "deepseek-v4-pro",
          temperature: 0.45,
          max_tokens: 3000,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Tu es un coach carrière. Tu réponds uniquement par un JSON valide, sans texte autour." },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (reponse.ok) {
        const donnees = await reponse.json();
        const texte = String(donnees?.choices?.[0]?.message?.content ?? "");
        const jsonTexte = texte.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
        const contenu = JSON.parse(jsonTexte) as ContenuCv;
        if (contenu.profil && Array.isArray(contenu.experiences)) {
          return {
            contenu: {
              profil: String(contenu.profil).slice(0, 900),
              experiences: contenu.experiences.slice(0, 6).map((x) => String(x).slice(0, 240)),
              competences: (contenu.competences ?? []).slice(0, 8).map((x) => String(x).slice(0, 80)),
              qualites: (contenu.qualites ?? []).slice(0, 4).map((x) => String(x).slice(0, 80)),
              lettre: avecLettre ? String(contenu.lettre ?? "").slice(0, 1400) : "",
              entretien: avecEntretien && Array.isArray(contenu.entretien)
                ? contenu.entretien.slice(0, 5).map((q) => ({
                  question: String(q.question ?? "").slice(0, 180),
                  reponse: String(q.reponse ?? "").slice(0, 500),
                })).filter((q) => q.question)
                : [],
            },
            moteur: "deepseek",
          };
        }
      }
    } catch (erreurDeepSeek) {
      console.error("CV DeepSeek indisponible, bascule Gemini :", erreurDeepSeek);
    }
  }

  if (cle) {
    try {
      const reponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent?key=${cle}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.5,
              maxOutputTokens: 3000,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (reponse.ok) {
        const donnees = await reponse.json();
        const texte = (donnees?.candidates?.[0]?.content?.parts ?? [])
          .map((p: { text?: string }) => p.text ?? "")
          .join("");
        const jsonTexte = texte.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
        const contenu = JSON.parse(jsonTexte) as ContenuCv;
        if (contenu.profil && Array.isArray(contenu.experiences)) {
          return {
            contenu: {
              profil: String(contenu.profil).slice(0, 900),
              experiences: contenu.experiences.slice(0, 6).map((x) => String(x).slice(0, 240)),
              competences: (contenu.competences ?? []).slice(0, 8).map((x) => String(x).slice(0, 80)),
              qualites: (contenu.qualites ?? []).slice(0, 4).map((x) => String(x).slice(0, 80)),
              lettre: avecLettre ? String(contenu.lettre ?? "").slice(0, 1400) : "",
              entretien: avecEntretien && Array.isArray(contenu.entretien)
                ? contenu.entretien.slice(0, 5).map((q) => ({
                  question: String(q.question ?? "").slice(0, 180),
                  reponse: String(q.reponse ?? "").slice(0, 500),
                })).filter((q) => q.question)
                : [],
            },
            moteur: "gemini",
          };
        }
      }
    } catch (erreurGemini) {
      console.error("CV Gemini indisponible, version locale :", erreurGemini);
      // On retombe sur une version locale propre.
    }
  }

  const experiences = nettoyer(corps.experiences, 1000)
    .split(/\n+/)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 5);
  return {
    contenu: {
      profil:
        `Je suis ${nettoyer(corps.prenom, 40)} ${nettoyer(corps.nom, 60)}, candidat(e) au poste de ` +
        `${nettoyer(corps.poste, 100)}. Ma formation et mes projets m'ont permis de développer ` +
        `des compétences concrètes que je souhaite mettre au service d'une équipe ambitieuse.`,
    experiences: experiences.length ? experiences : [
      "Réalisation de projets académiques et personnels en lien avec le poste visé.",
      "Travail en équipe, organisation et respect des délais.",
      "Utilisation d'outils numériques pour produire des livrables de qualité.",
    ],
    competences: nettoyer(corps.competences, 600)
      .split(/[,;]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 8),
    qualites: nettoyer(corps.qualites, 400)
      .split(/[,;]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 4),
    lettre:
      avecLettre
        ? `Votre offre de ${nettoyer(corps.poste, 100)} correspond à mon projet professionnel. ` +
          `Je souhaite mettre à profit ma formation et ma motivation pour contribuer à vos résultats.`
        : "",
    entretien: avecEntretien
      ? [
        {
          question: "Présentez-vous en quelques phrases.",
          reponse: "Donnez votre formation, votre projet et une réalisation concrète en lien avec le poste.",
        },
        {
          question: "Pourquoi ce poste et cette entreprise ?",
          reponse: "Reliez vos compétences aux missions de l’offre et montrez votre motivation.",
        },
        {
          question: "Parlez-moi d’un projet dont vous êtes fier(e).",
          reponse: "Décrivez le contexte, votre action et le résultat obtenu avec un chiffre si possible.",
        },
        {
          question: "Quelles sont vos forces et vos axes d’amélioration ?",
          reponse: "Citez deux forces utiles au poste et un axe sur lequel vous travaillez déjà.",
        },
        {
          question: "Avez-vous des questions ?",
          reponse: "Préparez une question sur les missions, l’équipe ou les priorités des trois premiers mois.",
        },
      ]
      : [],
    },
    moteur: "local",
  };
}

function envelopper(
  texte: string,
  police: PDFFont,
  taille: number,
  largeur: number,
): string[] {
  const mots = texte.replace(/\s+/g, " ").trim().split(" ");
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of mots) {
    const essai = `${ligne} ${mot}`.trim();
    if (police.widthOfTextAtSize(essai, taille) > largeur && ligne) {
      lignes.push(ligne);
      ligne = mot;
    } else {
      ligne = essai;
    }
  }
  if (ligne) lignes.push(ligne);
  return lignes;
}

async function construirePdf(corps: CorpsCv, contenu: ContenuCv): Promise<Uint8Array> {
  const template = MODELES[corps.template ?? "moderne"] ?? MODELES.moderne;
  const pdf = await PDFDocument.create();
  const largeur = 595.28;
  const hauteur = 841.89;
  const marge = 46;
  const bas = 62; // zone reservee au pied de page
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(template.accent[0], template.accent[1], template.accent[2]);
  const encre = rgb(0.10, 0.13, 0.17);
  const gris = rgb(0.38, 0.42, 0.48);
  let page = pdf.addPage([largeur, hauteur]);
  let y = hauteur - 46;
  let numeroPage = 1;
  const nomComplet = `${corps.prenom ?? ""} ${corps.nom ?? ""}`.trim().toUpperCase() || "VOTRE NOM";
  const nomLisible = `${corps.prenom ?? ""} ${corps.nom ?? ""}`.trim();

  const pied = (p: typeof page) => {
    p.drawText("CV AFRICA · e-booklive · ebooklive.offboard-hub.com/ebook-africa/cv", {
      x: marge, y: 28, size: 7.2, font, color: gris,
    });
    p.drawText(`${numeroPage}`, { x: largeur - marge - 6, y: 28, size: 7.2, font, color: gris });
  };
  const nouvellePage = () => {
    pied(page);
    page = pdf.addPage([largeur, hauteur]);
    numeroPage += 1;
    y = hauteur - 50;
    page.drawText(nomLisible || "CV", { x: marge, y: y - 6, size: 8.8, font: bold, color: accent });
    page.drawLine({ start: { x: marge, y: y - 13 }, end: { x: largeur - marge, y: y - 13 }, thickness: 0.6, color: accent, opacity: 0.32 });
    y -= 32;
  };
  const ensure = (h: number) => { if (y - h < bas) nouvellePage(); };

  // Bandeau d'en-tete
  page.drawRectangle({ x: 0, y: y - 94, width: largeur, height: 140, color: accent });
  const aPhoto = String(corps.photo_base64 ?? "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").length > 100;
  let tailleNom = 25;
  const largeurNom = largeur - 2 * marge - (aPhoto ? 86 : 0);
  while (tailleNom > 15 && bold.widthOfTextAtSize(nomComplet, tailleNom) > largeurNom) tailleNom -= 1;
  while (bold.widthOfTextAtSize(nomComplet, tailleNom) > largeurNom && nomComplet.length > 8) {
    // securite : reduit encore si le nom est tres long
    tailleNom = Math.max(13, tailleNom - 1);
    if (tailleNom <= 13) break;
  }
  page.drawText(nomComplet, { x: marge, y: y - 24, size: tailleNom, font: bold, color: rgb(1, 1, 1) });
  const posteTxt = nettoyer(corps.poste, 100) || "Candidat(e)";
  let taillePoste = 11.5;
  while (taillePoste > 8 && font.widthOfTextAtSize(posteTxt, taillePoste) > largeur - 2 * marge - (aPhoto ? 86 : 0)) taillePoste -= 0.5;
  page.drawText(posteTxt, { x: marge, y: y - 48, size: taillePoste, font, color: rgb(0.94, 0.97, 0.96) });
  const contact = [corps.email, corps.telephone, corps.ville].filter(Boolean).join("  ·  ");
  const lignesContact = envelopper(contact, font, 8.5, largeur - 2 * marge - (aPhoto ? 86 : 0)).slice(0, 2);
  lignesContact.forEach((ligne, i) => {
    page.drawText(ligne, { x: marge, y: y - 68 - i * 11, size: 8.5, font, color: rgb(0.90, 0.94, 0.93) });
  });

  // Photo optionnelle en haut a droite
  const photoBrute = String(corps.photo_base64 ?? "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  if (aPhoto) {
    try {
      const binaire = atob(photoBrute);
      const octets = Uint8Array.from(binaire, (c) => c.charCodeAt(0));
      const image = octets[0] === 0x89 && octets[1] === 0x50 ? await pdf.embedPng(octets) : await pdf.embedJpg(octets);
      const taillePhoto = 70;
      const xPhoto = largeur - marge - taillePhoto;
      const yPhoto = y - 88;
      page.drawRectangle({ x: xPhoto - 3, y: yPhoto - 3, width: taillePhoto + 6, height: taillePhoto + 6, color: rgb(1, 1, 1), opacity: 0.94 });
      page.drawImage(image, { x: xPhoto, y: yPhoto, width: taillePhoto, height: taillePhoto });
    } catch (e) {
      console.error("photo CV ignorée :", e);
    }
  }
  y -= 128;

  const section = (titre: string) => {
    ensure(42);
    y -= 14;
    page.drawText(titre.toUpperCase(), { x: marge, y, size: 9.5, font: bold, color: accent });
    page.drawLine({ start: { x: marge, y: y - 5 }, end: { x: largeur - marge, y: y - 5 }, thickness: 0.8, color: accent, opacity: 0.35 });
    y -= 17;
  };
  const paragraphe = (texte: string, taille = 9.2) => {
    for (const ligne of envelopper(texte, font, taille, largeur - 2 * marge)) {
      ensure(taille + 6);
      page.drawText(ligne, { x: marge, y, size: taille, font, color: encre });
      y -= taille + 3.4;
    }
  };

  section("Profil");
  paragraphe(contenu.profil);
  y -= 2;

  if (String(corps.parcours ?? "").trim()) {
    section("Parcours & motivations");
    paragraphe(nettoyer(corps.parcours, 1200), 9.0);
    y -= 2;
  }

  section("Expériences & projets");
  for (const experience of contenu.experiences) {
    const lignes = envelopper(experience, font, 9.0, largeur - 2 * marge - 12);
    for (let i = 0; i < lignes.length; i++) {
      ensure(16);
      if (i === 0) page.drawText("•", { x: marge, y, size: 10, font: bold, color: accent });
      page.drawText(lignes[i], { x: marge + 12, y, size: 9.0, font, color: encre });
      y -= 13.2;
    }
    y -= 2.5;
  }

  section("Formation");
  paragraphe(nettoyer(corps.formation, 500) || "Formation à préciser.", 9.0);

  section("Compétences");
  const competences = contenu.competences.length
    ? contenu.competences
    : nettoyer(corps.competences, 500).split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
  const colonnes = 2;
  const largeurColonne = (largeur - 2 * marge) / colonnes;
  for (let i = 0; i < competences.length; i++) {
    const colonne = i % colonnes;
    if (colonne === 0 && i > 0) y -= 15;
    ensure(15);
    const competence = envelopper(competences[i], font, 8.8, largeurColonne - 14)[0] ?? "";
    if (competence) {
      page.drawText(`• ${competence}`, { x: marge + colonne * largeurColonne, y, size: 8.8, font, color: encre });
    }
  }
  y -= 22;

  section("Langues & qualités");
  const langues = nettoyer(corps.langues, 300);
  const qualites = contenu.qualites.length ? contenu.qualites.join("  ·  ") : nettoyer(corps.qualites, 300);
  paragraphe([langues, qualites].filter(Boolean).join("  ·  ") || "À compléter.", 9.0);

  // Les competences peuvent etre nombreuses : on s'assure que le pied est pose sur la derniere page.
  pied(page);

  const offre = corps.offre === "pack" ? "pack" : corps.offre === "cv_lettre" ? "cv_lettre" : "cv";
  const nomCompletLisible = `${corps.prenom ?? ""} ${corps.nom ?? ""}`.trim();

  if (offre !== "cv" && contenu.lettre.trim()) {
    const lettrePage = pdf.addPage([595.28, 841.89]);
    let ly = 841.89 - 46;
    lettrePage.drawRectangle({
      x: 0, y: ly - 70, width: largeur, height: 105, color: accent,
    });
    lettrePage.drawText("LETTRE DE MOTIVATION", {
      x: marge, y: ly - 28, size: 16, font: bold, color: rgb(1, 1, 1),
    });
    lettrePage.drawText(nomCompletLisible, {
      x: marge, y: ly - 50, size: 9.5, font, color: rgb(0.94, 0.97, 0.96),
    });
    ly -= 105;
    const destination = nettoyer(corps.ville, 80) || "Votre ville";
    ly -= 18;
    lettrePage.drawText(`${destination}, le ${new Date().toLocaleDateString("fr-FR")}`, {
      x: marge, y: ly, size: 8.8, font, color: gris,
    });
    ly -= 26;
    for (const paragrapheLettre of contenu.lettre.split(/\n+/)) {
      for (const ligne of envelopper(paragrapheLettre, font, 10, largeur - 2 * marge)) {
        lettrePage.drawText(ligne, { x: marge, y: ly, size: 10, font, color: encre });
        ly -= 15;
      }
      ly -= 10;
    }
    ly -= 14;
    lettrePage.drawText(nomCompletLisible, {
      x: marge, y: ly, size: 10, font: bold, color: encre,
    });
    lettrePage.drawText("CV AFRICA · e-booklive · ebooklive.offboard-hub.com/ebook-africa/cv", {
      x: marge, y: 28, size: 7.2, font, color: gris,
    });
  }

  if (offre === "pack" && contenu.entretien.length) {
    let entretienPage = pdf.addPage([595.28, 841.89]);
    let ey = 841.89 - 46;
    entretienPage.drawRectangle({
      x: 0, y: ey - 70, width: largeur, height: 105, color: accent,
    });
    entretienPage.drawText("PRÉPARATION À L'ENTRETIEN", {
      x: marge, y: ey - 28, size: 16, font: bold, color: rgb(1, 1, 1),
    });
    entretienPage.drawText("5 questions probables + conseils de réponse", {
      x: marge, y: ey - 50, size: 9.5, font, color: rgb(0.94, 0.97, 0.96),
    });
    ey -= 105;
    for (let i = 0; i < contenu.entretien.length; i++) {
      const item = contenu.entretien[i];
      if (ey < 150) {
        entretienPage = pdf.addPage([595.28, 841.89]);
        ey = 841.89 - 60;
      }
      ey -= 22;
      entretienPage.drawText(`Q${i + 1}. ${item.question}`.slice(0, 90), {
        x: marge, y: ey, size: 10, font: bold, color: accent,
      });
      ey -= 15;
      for (const ligne of envelopper(item.reponse, font, 9.2, largeur - 2 * marge)) {
        entretienPage.drawText(ligne, { x: marge, y: ey, size: 9.2, font, color: encre });
        ey -= 13;
      }
      ey -= 10;
    }
    entretienPage.drawText("CV AFRICA · e-booklive · ebooklive.offboard-hub.com/ebook-africa/cv", {
      x: marge, y: 28, size: 7.2, font, color: gris,
    });
  }

  return await pdf.save();
}

function emailHtml(corps: CorpsCv, contenu: ContenuCv): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#0b1220;color:#f4efe6;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:30px 20px">
    <div style="font-size:18px;font-weight:800;color:#e7b84b;margin-bottom:18px">CV AFRICA · e-booklive</div>
    <h1 style="font-size:24px;margin:0 0 10px">Votre CV est prêt, ${corps.prenom ?? ""} 🎉</h1>
    <p style="font-size:14px;line-height:1.7;color:#b9c3d3">
      Votre CV professionnel est en pièce jointe de cet email. Vous pouvez le télécharger,
      l’imprimer ou l’envoyer directement aux recruteurs.
    </p>
    <div style="background:#111827;border:1px solid #2b3a4f;border-radius:14px;padding:16px;margin:20px 0">
      <p style="margin:0 0 8px;color:#e7b84b;font-size:12px;font-weight:700">VOTRE PROFIL</p>
      <p style="margin:0;color:#e8edf5;font-size:13px;line-height:1.6">${contenu.profil.replace(/</g, "&lt;")}</p>
    </div>
    <p style="font-size:12px;line-height:1.6;color:#8ea0b8">
      Un conseil : adaptez le titre du CV à chaque offre et envoyez-le en PDF.
      Pour toute question, répondez à cet email.
    </p>
    <p style="font-size:11px;color:#64748b;margin-top:24px">© e-booklive · CV Africa</p>
  </div>
</body></html>`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  try {
    const corps = (await req.json().catch(() => ({}))) as CorpsCv;
    const envoyer = corps.envoyer === true;
    // Un envoi email payant (CV / lettre / pack) n'est autorisé que depuis
    // cv-africa-verify (appel interne avec la clé service_role).
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const entete = req.headers.get("Authorization") ?? "";
    const appelInterne = !!serviceKey && entete === `Bearer ${serviceKey}`;
    if (envoyer && !appelInterne) {
      return erreur("Paiement requis pour envoyer votre CV par email.", 403);
    }
    const email = nettoyer(corps.email, 160).toLowerCase();
    const prenom = nettoyer(corps.prenom, 40);
    const nom = nettoyer(corps.nom, 70);
    const poste = nettoyer(corps.poste, 120);

    if (prenom.length < 2) return erreur("Renseignez votre prénom.");
    if (nom.length < 2) return erreur("Renseignez votre nom.");
    if (!emailValide(email)) return erreur("Renseignez un email valide.");
    if (poste.length < 3) return erreur("Renseignez le poste visé.");

    const { contenu, moteur } = await genererContenu({
      ...corps,
      prenom,
      nom,
      email,
      poste,
    });
    const pdf = await construirePdf({ ...corps, prenom, nom, email, poste }, contenu);

    let emailEnvoye = false;
    let erreurEmail: string | null = null;
    if (envoyer) {
      const cle = Deno.env.get("RESEND_API_KEY");
      const from = Deno.env.get("RESEND_FROM_EMAIL") ??
        "e-booklive <bonjour@e-booklive.offboard-hub.com>";
      if (!cle) {
        erreurEmail = "RESEND_API_KEY non configurée.";
      } else {
        try {
          const reponse = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cle}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from,
              to: [email],
              subject: `Votre CV Africa est prêt — ${prenom}`,
              html: emailHtml({ ...corps, prenom, nom, email, poste }, contenu),
              attachments: [{
                filename: `CV-${prenom}-${nom}.pdf`.replace(/[^\w.-]+/g, "-"),
                content: base64(pdf),
              }],
            }),
            signal: AbortSignal.timeout(30_000),
          });
          const donnees = await reponse.json().catch(() => ({}));
          if (!reponse.ok) erreurEmail = donnees?.message ?? `Resend HTTP ${reponse.status}`;
          else emailEnvoye = true;
        } catch (e) {
          erreurEmail = e instanceof Error ? e.message : String(e);
        }
      }
    }

    return json({
      success: true,
      contenu,
      moteur,
      email_envoye: emailEnvoye,
      erreur_email: erreurEmail,
      message: emailEnvoye
        ? "Votre CV a été envoyé par email."
        : "Votre CV est prêt. Téléchargez-le ou demandez l’envoi par email.",
    });
  } catch (e) {
    console.error("cv-africa :", e);
    return erreur("Impossible de générer le CV pour le moment.", 500);
  }
});

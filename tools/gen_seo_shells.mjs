import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const index = fs.readFileSync(path.join(root, "web", "index.html"), "utf8");

const pages = {
  "ebook-maroc": {
    title: "Ebook Maroc — librairie numérique PDF | e-booklive",
    description: "La librairie numérique des entrepreneurs marocains : livres PDF en français, darija et arabe pour entreprendre, vendre et bâtir un projet au Maroc.",
  },
  "ebook-africa": {
    title: "Ebook Africa — librairie numérique PDF | e-booklive",
    description: "La librairie numérique de l’Afrique francophone : livres PDF pour entreprendre, vendre et grandir. CV Africa pour préparer votre carrière.",
  },
  "ebook-africa/cv": {
    title: "CV Africa — ton CV professionnel en 2 minutes | e-booklive",
    description: "Crée ton CV professionnel avec l’IA : formulaire guidé, modèles modernes et PDF envoyé par email. Pour les jeunes francophones d’Afrique.",
  },
  "cv-africa": {
    title: "CV Africa — ton CV professionnel en 2 minutes | e-booklive",
    description: "Crée ton CV professionnel avec l’IA : formulaire guidé, modèles modernes et PDF envoyé par email. Pour les jeunes francophones d’Afrique.",
  },
  "agents-ia": {
    title: "Agents IA — une seule Awa, cinq modes | e-booklive",
    description: "Awa, l’assistante e-booklive, propose cinq modes : Conseillère, Coach, Carnet, Business et Community Manager. Une seule conversation, plusieurs façons d’être aidé.",
  },
  "boutique": {
    title: "La Boutique — kits business sur mesure | e-booklive",
    description: "Choisissez votre secteur et votre offre : livre 22 pages, prompts IA + scripts et Pack complet adaptés à votre métier et à votre pays.",
  },
  "studio-agence": {
    title: "Studio Agence — direct, Vitrine Miroir et chat IA | e-booklive",
    description: "Découvrez Studio Agence : 3 agents IA ouverts (chatbot site, cerveau d’entreprise, prospection B2B), essai 7 jours et packs dès 990 DH/mois. Instagram et WhatsApp arrivent sous 7 jours.",
  },
  "assistant": {
    title: "Awa — assistante e-booklive | e-booklive",
    description: "Discutez avec Awa, l’assistante e-booklive : livres, CV Africa, kits business et conseils pour avancer.",
  },
  "communaute": {
    title: "Communauté e-booklive — entrepreneurs et créateurs | e-booklive",
    description: "Découvrez les parcours, conseils et retours d’expérience de la communauté e-booklive en Afrique francophone.",
  },
  "guide": {
    title: "Guide & Tutoriel — commander, animer, vendre | e-booklive",
    description: "Le guide pas à pas pour choisir votre kit, ouvrir votre Studio Agence et vendre en direct.",
  },
  "faq": {
    title: "FAQ et aide | e-booklive",
    description: "Réponses aux questions fréquentes sur les kits business et le Studio Agence e-booklive.",
  },
  "contact": {
    title: "Contact et assistance | e-booklive",
    description: "Contactez e-booklive par email ou WhatsApp pour vos commandes, paiements et données personnelles.",
  },
  "cgv": {
    title: "Conditions générales de vente | e-booklive",
    description: "Conditions de vente des kits business et du Studio Agence e-booklive : prix, paiement, livraison et rétractation.",
  },
  "confidentialite": {
    title: "Politique de confidentialité | e-booklive",
    description: "Comment e-booklive collecte, utilise et protège vos données personnelles.",
  },
  "remboursement": {
    title: "Politique de remboursement | e-booklive",
    description: "Conditions et procédure de remboursement des kits et du Studio Agence e-booklive.",
  },
  "mentions-legales": {
    title: "Mentions légales | e-booklive",
    description: "Éditeur, hébergement, paiements et informations légales du site e-booklive.",
  },
};

const base = "https://e-booklive.offboard-hub.com";
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

for (const [route, page] of Object.entries(pages)) {
  let html = index;
  // Le build Flutter ne traite que index.html : on fige la base pour les coquilles.
  html = html.replaceAll("$FLUTTER_BASE_HREF", "/");
  html = html.replace(
    '<link rel="canonical" href="https://e-booklive.offboard-hub.com/">',
    `<link rel="canonical" href="${base}/${route}">`,
  );
  html = html.replace(
    '<meta property="og:url" content="https://e-booklive.offboard-hub.com/">',
    `<meta property="og:url" content="${base}/${route}">`,
  );
  html = html.replace(
    /<title>[^<]*<\/title>/,
    `<title>${esc(page.title)}</title>`,
  );
  html = html.replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${esc(page.description)}">`,
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${esc(page.title)}">`,
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${esc(page.description)}">`,
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*">/,
    `<meta name="twitter:title" content="${esc(page.title)}">`,
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*">/,
    `<meta name="twitter:description" content="${esc(page.description)}">`,
  );
  fs.mkdirSync(path.dirname(path.join(root, "web", `${route}.html`)), { recursive: true });
  fs.writeFileSync(path.join(root, "web", `${route}.html`), html, "utf8");
  console.log(`web/${route}.html`);
}

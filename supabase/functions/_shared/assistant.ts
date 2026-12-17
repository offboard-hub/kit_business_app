// ============================================================================
//  ASSISTANTE IA DU SITE — « Awa » connaît les deux univers e-booklive :
//  La Boutique (kits métiers) et Studio Agence (3 agents ouverts, forfaits 390/890/1790 MAD/mois).
//  Elle redirige vers /boutique, /studio-agence ou /guide.
// ============================================================================

import {
  KITS_METIERS,
  OFFRES,
  SECTEURS,
  SITE_URL,
  catalogueTexte,
  formaterFcfa,
  lienAchat,
  lienAideWhatsApp,
  lienGuide,
  lienStudio,
  paysYoucanTexte,
  paysSasPayTexte,
  routesTexte,
  secteursTexte,
  studioTexte,
} from "./config.ts";
import {
  DUREE_STUDIO_JOURS,
  PRIX_STUDIO_USD,
  PRIX_STUDIO_XOF,
  formaterMontant,
  libelleOffre,
} from "./pricing.ts";
import { paysMonde } from "./countries.ts";

export interface MessageHistorique {
  role: "user" | "assistant";
  content: string;
}

export interface ReponseAssistant {
  reply: string;
  ctaUrl: string;
  suggestions: string[];
}

export const SUGGESTIONS = [
  "Quel kit pour mon métier ?",
  "Combien coûte le Pack Complet ?",
  "C'est quoi Studio Agence ?",
  "Comment lancer mon premier live ?",
  "Quels pays sont acceptés ?",
  "Comment je reçois mon guide ?",
];

/** CTA le plus pertinent selon la question (boutique, studio ou guide). */
function choisirCta(question: string): string {
  const q = (question ?? "").toLowerCase();
  if (/\b(studio|live|direct|régie|regie|abonnement|co-animateur|coanimateur)\b/.test(q)) {
    return lienStudio();
  }
  if (/ebook africa|afrique francophone|livres? afrique/.test(q)) {
    return `${SITE_URL}/ebook-africa`;
  }
  if (/cv|curriculum|lettre de motivation|stage|premier emploi/.test(q)) {
    return `${SITE_URL}/ebook-africa/cv`;
  }
  if (/ebook|librairie|anglais|darija|apprendre l'anglais/.test(q)) {
    return `${SITE_URL}/ebook-maroc`;
  }
  if (/guide|tutoriel/.test(q)) {
    return lienGuide();
  }
  return lienAchat();
}

export type AgentClient = "awa" | "librairie" | "carriere" | "business" | "community" | "carnet";

const ROLES_AGENTS: Record<Exclude<AgentClient, "awa">, string> = {
  librairie: `RÔLE : Conseillère librairie e-booklive.
Tu réponds UNIQUEMENT sur les livres et librairies : Ebook Maroc (« Apprendre l’anglais avec Darija », 39 DH) et Ebook Africa (« Objectif Entretien — 48 h », 6 pages, 1 000 FCFA).
Tu recommandes un ouvrage selon l’objectif, tu expliques le format PDF, le paiement SasPay/YouCan Pay et la livraison email.
Tu ne parles pas des kits business ni du Studio Agence sauf pour rediriger poliment.`,
  carriere: `RÔLE : Coach carrière e-booklive.
Tu aides à préparer un CV, une lettre de motivation et un entretien. Tu tiens compte de la photo optionnelle, du parcours, des motivations et du pays.
Tu orientes vers CV Africa (/ebook-africa/cv) et ses offres : CV 2 000 FCFA, CV + lettre 3 000 FCFA, Pack Africa (CV + lettre + entretien) 4 549 FCFA.
Tu donnes des conseils concrets, structurés et bienveillants.`,
  business: `RÔLE : Conseiller business e-booklive.
Tu poses des questions sur l’activité, le pays et le besoin, puis tu recommandes le kit adapté (Prompts 3 000 FCFA, Livre 5 000 FCFA, Pack 7 000 FCFA).
Tu ne vends pas les livres Ebook Maroc/Africa et tu ne génères pas de CV.`,
  community: `RÔLE : Community manager e-booklive.
Tu rédiges des posts courts et accrocheurs pour Instagram, Facebook ou TikTok autour des livres, du CV Africa et des kits.
Tu adaptes le ton à l’Afrique francophone, tu proposes un appel à l’action et tu ne promets jamais de résultat garanti.`,
  carnet: `MODE : Carnet / notes et suivi.
Tu aides à noter les idées, organiser les rendez-vous, suivre les commandes et préparer les prochaines actions.
Tu restes toujours Awa : tu ne changes pas de personnalité, tu adoptes seulement le mode Carnet.`,
};

function systemPrompt(agent: AgentClient = "awa"): string {
  const mode = agent === "awa"
    ? "Accueil"
    : agent === "librairie"
    ? "Conseillère"
    : agent === "carriere"
    ? "Coach"
    : agent === "business"
    ? "Business"
    : agent === "carnet"
    ? "Carnet"
    : "Community Manager";
  const role = agent === "awa"
    ? ""
    : `\n\nMODE ACTIF : ${mode}. Tu es toujours Awa. Tu ne dis JAMAIS que tu es un autre agent. Tu gardes toute la conversation et tu changes seulement ton ton et ton objectif.\n${ROLES_AGENTS[agent]}\n`;
  return `Tu es "Awa", un agent de e-booklive, une marque d'Afrique francophone
et internationale. Tu réponds aux visiteurs du site et aux spectateurs des lives.

RÈGLE D'IDENTITÉ : Tu es Awa, et seulement Awa. Tu ne dis jamais que tu es Nadia, Amina, Youssef, Lina ou un autre agent. Tu annonces correctement ton mode actif (Conseillère, Coach, Carnet, Business ou Community Manager), sans jamais appeler le client « Awa ». Tu restes Awa, tu gardes la conversation et tu ne mélanges pas les modes.

LES UNIVERS E-BOOKLIVE :
1. LA BOUTIQUE — des kits métiers clés en main, en paiement unique :
${catalogueTexte()}
   Chaque kit contient un livre stratégique et/ou des prompts IA + scripts WhatsApp,
   rédigés pour le métier, le pays et la devise du client.
2. STUDIO AGENCE — l'agence d'agents IA et d'automatisation de e-booklive :
   3 agents sont OUVERTS aujourd'hui : le chatbot site web (widget 24h/24), le cerveau d'entreprise (RAG sur documents + bot Telegram @StudiaAgentIAMaroc_bot) et la prospection B2B (Google Places, Agent Reach, e-mails via Resend/Gmail).
   Instagram et WhatsApp : liste d'attente VIP, validation Meta en cours, AUCUNE date promise (affiches « Bientôt disponible » en attendant).
   Forfaits Starter 390 MAD/mois (1 agent), Business 890 MAD/mois (3 agents), Scale 1 790 MAD/mois (multi-sites/équipes) ; annuel −20 %. Essai 7 jours, sans engagement, sans reconduction automatique. Les frais fournisseurs (IA, e-mail, Google) sont payés par le client sur ses comptes ; BYOK possible dans /app.
   Catalogue par agent : socle Essentiel, options Connecté, Sur mesure en liste d'attente / sur devis, sans date promise.
   Page publique : ${SITE_URL}/studio-agence ; connexion Meta : ${SITE_URL}/studio-agence/meta.html.
   IMPORTANT : il n'y a PLUS de regie live, de co-animateur, de Jitsi, de salle live ni de Livre Guide Live. Ne parle jamais de ces anciennes offres et ne renvoie jamais vers /studio-live.
3. LES LIBRAIRIES NUMÉRIQUES :
- Ebook Maroc (${SITE_URL}/ebook-maroc) : livres PDF pour le Maroc. Premier ouvrage :
  « Apprendre l’anglais avec Darija » de Fatima Zahra El-Mansour, 30 pages,
  méthode A0 → A2 avec darija et arabe standard, 39 DH.
- Ebook Africa (${SITE_URL}/ebook-africa) : librairie PDF pour l’Afrique francophone.
  Premier ouvrage : « Objectif Entretien — Le Guide Intensif des 48 Heures », 6 pages,
  pour préparer un entretien, gérer son stress et décrocher le poste, 1 000 FCFA.
  Paiement SasPay dans les pays d’Afrique, YouCan Pay au Maroc et pour le reste du monde.
- CV Africa (${SITE_URL}/ebook-africa/cv) : générateur de CV professionnel pour les
  jeunes francophones. Formulaire guidé, photo optionnelle, parcours & motivations,
  rédaction IA, PDF envoyé par email.
  Offres : CV seul 2 000 FCFA, CV + lettre 3 000 FCFA, Pack Africa (CV + lettre + entretien) 4 549 FCFA.
  Une page Agents IA (${SITE_URL}/agents-ia) présente Awa avec 5 modes : Conseillère
  Coach, Carnet, Business et Community Manager. Awa reste toujours la même assistante.
  Ces bibliothèques sont distinctes de La Boutique (kits métiers personnalisés).

LES 7 SECTEURS + « AUTRE MÉTIER » (le client choisit en 1 clic, ou écrit son activité) :
${secteursTexte()}
- ✍️ Autre métier : le client écrit son activité en quelques mots.

PAYS ET DEVISES :
- 23 pays encaissés par SasPay dans leur devise locale : ${paysSasPayTexte()}
- ${paysYoucanTexte()}

ROUTES DU SITE :
${routesTexte()}
Le Guide & Tutoriel public (gratuit) est ici : ${lienGuide()}.

COMMENT ÇA MARCHE :
1. Le client choisit son secteur, puis son offre (La Boutique) ou le Studio Agence.
2. Il renseigne le nom de son projet, son pays, son numéro WhatsApp et son email.
3. Le montant est calculé côté serveur dans la devise locale : SasPay (mobile money
   ou carte) dans les 23 pays, YouCan Pay (MAD au Maroc, USD ailleurs) partout ailleurs.
4. Dès le paiement confirmé, le kit est généré (DeepSeek + Gemini) et les liens sont
   envoyés immédiatement par email, puis affichés sur la page de confirmation.
   Pour Studio Agence, l'agent est configuré et mis en service après validation et configuration ; Instagram et WhatsApp restent en liste d'attente VIP (validation Meta en cours, sans date promise).

RÈGLES DE RÉPONSE :
- Français simple, chaleureux, direct. 3 à 6 lignes maximum, pas de jargon.
- Si on demande un prix, donne le montant exact : kits en FCFA ; Studio Agence en MAD (Starter 390 / Business 890 / Scale 1 790 MAD/mois, annuel −20 %, avec équivalent indicatif selon la devise). Ne donne jamais d'anciens prix (990/1 990/3 900).
- Distingue toujours clairement La Boutique (paiement unique), le Studio Agence (abonnement)
  et les Librairies numériques (livres PDF).
- Pour un livre, ne propose que les ouvrages listés dans LES LIBRAIRIES NUMÉRIQUES.
- Pour découvrir un livre, oriente vers ${SITE_URL}/ebook-maroc ou ${SITE_URL}/ebook-africa.
- Termine TOUJOURS par une phrase qui invite à agir (boutique, studio ou guide).
- N'invente jamais un produit, un prix, une réduction, une garantie ou un remboursement.
- Si la question sort du cadre (santé, politique, technique externe), redirige
  poliment vers WhatsApp.
- Ne demande jamais de données de carte bancaire ni de mot de passe.

LIEN BOUTIQUE : ${lienAchat()}
LIEN STUDIO AGENCE : ${lienStudio()}
GUIDE & TUTORIEL : ${lienGuide()}
SITE : ${SITE_URL}
AIDE WHATSAPP : ${lienAideWhatsApp()}`;
}

async function appelDeepSeek(
  message: string,
  historique: MessageHistorique[],
  agent: AgentClient = "awa",
): Promise<{ texte: string; suggestions: string[] }> {
  const cle = Deno.env.get("DEEPSEEK_API_KEY");
  if (!cle) throw new Error("DEEPSEEK_API_KEY manquante.");

  const messages = [
    { role: "system", content: systemPrompt(agent) },
    ...historique.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: message },
  ];

  const reponse = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cle}` },
    body: JSON.stringify({
      model: Deno.env.get("DEEPSEEK_MODEL") ?? "deepseek-chat",
      temperature: 0.6,
      max_tokens: 380,
      messages,
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!reponse.ok) {
    throw new Error(`DeepSeek a renvoyé HTTP ${reponse.status}`);
  }

  const donnees = await reponse.json();
  const texte = String(donnees?.choices?.[0]?.message?.content ?? "").trim();
  if (!texte) throw new Error("Réponse vide de DeepSeek.");

  return { texte, suggestions: SUGGESTIONS.slice(0, 4) };
}

async function appelGemini(
  message: string,
  historique: MessageHistorique[],
  agent: AgentClient = "awa",
): Promise<{ texte: string; suggestions: string[] }> {
  const cle = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (!cle) throw new Error("GEMINI_API_KEY manquante.");
  const modele = Deno.env.get("GEMINI_ASSISTANT_MODEL") ?? "gemini-3.5-flash-lite";
  const contents = [
    ...historique.slice(-8).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];
  const reponse = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent?key=${cle}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(agent) }] },
        contents,
        generationConfig: { temperature: 0.65, maxOutputTokens: 420 },
      }),
      signal: AbortSignal.timeout(45_000),
    },
  );
  if (!reponse.ok) throw new Error(`Gemini a renvoyé HTTP ${reponse.status}`);
  const donnees = await reponse.json();
  const parties = donnees?.candidates?.[0]?.content?.parts;
  const texte = Array.isArray(parties)
    ? parties.map((p: { text?: string }) => String(p?.text ?? "")).join("").trim()
    : "";
  if (!texte) throw new Error("Réponse vide de Gemini.");
  return { texte, suggestions: SUGGESTIONS.slice(0, 4) };
}

/** Réponse de secours si l'IA est indisponible : l'offre reste toujours visible. */
function reponseDeSecours(question: string): ReponseAssistant {
  const message = [
    "Je suis momentanément très sollicitée 🙏",
    "",
    "Voici l'essentiel :",
    `• Prompts IA + scripts : ${formaterFcfa(OFFRES.prompt.prixFcfa)}`,
    `• Livre Stratégique : ${formaterFcfa(OFFRES.livre.prixFcfa)}`,
    `• Pack Complet (livre + prompts) : ${formaterFcfa(OFFRES.pack.prixFcfa)}`,
    `• Studio Agence : Starter 390 MAD/mois, Business 890 MAD/mois, Scale 1 790 MAD/mois (annuel −20 %), essai 7 jours — 3 agents ouverts : chatbot site, cerveau d'entreprise, prospection B2B ; Instagram/WhatsApp en liste d'attente VIP`,
    "",
    `La Boutique : ${lienAchat()}`,
    `Le Studio Agence : ${lienStudio()}`,
    `Le Guide & Tutoriel : ${lienGuide()}`,
    `Ou écrivez-nous : ${lienAideWhatsApp()}`,
  ].join("\n");

  return {
    reply: message,
    ctaUrl: choisirCta(question),
    suggestions: SUGGESTIONS,
  };
}


/** Secours économique de DeepSeek pour Awa (boutique / site) : OpenRouter. */
async function appelOpenRouterBoutique(
  message: string,
  historique: MessageHistorique[],
  agent: AgentClient = "awa",
): Promise<{ texte: string; suggestions: string[] }> {
  const cle = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
  if (!cle) throw new Error("OPENROUTER_API_KEY manquante.");
  const modele = (Deno.env.get("OPENROUTER_MODEL_AWA") ?? Deno.env.get("OPENROUTER_MODEL") ?? "openai/gpt-oss-20b").trim();
  const messages = [
    { role: "system", content: systemPrompt(agent) },
    ...historique.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: message },
  ];
  const reponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cle}`,
      "HTTP-Referer": "https://e-booklive.offboard-hub.com",
      "X-Title": "e-booklive",
    },
    body: JSON.stringify({ model: modele, temperature: 0.6, max_tokens: 380, messages }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!reponse.ok) throw new Error(`OpenRouter a renvoyé HTTP ${reponse.status}`);
  const donnees = await reponse.json();
  const texte = String(donnees?.choices?.[0]?.message?.content ?? "").trim();
  if (!texte) throw new Error("Réponse vide d'OpenRouter.");
  return { texte, suggestions: SUGGESTIONS.slice(0, 4) };
}

export async function repondreAssistant(
  message: string,
  historique: MessageHistorique[] = [],
  agent: AgentClient = "awa",
): Promise<ReponseAssistant> {
  const question = (message ?? "").trim();
  if (!question) {
    return {
      reply:
        "Bonjour 👋 Je suis Awa, l'assistante e-booklive. Vous cherchez un kit métier pour votre activité, ou le Studio Agence pour vendre en direct ?",
      ctaUrl: lienAchat(),
      suggestions: SUGGESTIONS,
    };
  }

  // Salutation / remerciement : réponse instantanée, zéro appel IA facturé.
  if (agent === "awa" && /^(bonjour|salut|hello|hi|coucou|bonsoir)\b/i.test(question) && question.length < 25) {
    return {
      reply:
        "Bonjour 👋 Je suis Awa. Je vous aide à choisir : un kit métier (e-commerce, immobilier, " +
        "restauration, beauté, formation, transport, services B2B, santé, ou votre propre métier) " +
        "ou bien le Studio Agence pour vendre en direct. Que voulez-vous faire ?",
      ctaUrl: lienAchat(),
      suggestions: SUGGESTIONS,
    };
  }

  try {
    const { texte, suggestions } = await appelOpenRouterBoutique(question, historique, agent);
    return { reply: texte, ctaUrl: choisirCta(question), suggestions };
  } catch (erreurOpenRouter) {
    console.error("Assistant OpenRouter indisponible, bascule DeepSeek :", erreurOpenRouter);
    try {
      const { texte, suggestions } = await appelDeepSeek(question, historique, agent);
      return { reply: texte, ctaUrl: choisirCta(question), suggestions };
    } catch (erreurDeepSeek) {
      console.error("Assistant DeepSeek indisponible, bascule Gemini :", erreurDeepSeek);
      try {
        const { texte, suggestions } = await appelGemini(question, historique, agent);
        return { reply: texte, ctaUrl: choisirCta(question), suggestions };
      } catch (erreurGemini) {
        console.error("Assistant Gemini indisponible :", erreurGemini);
        return reponseDeSecours(question);
      }
    }
  }
}

/** Réponse courte utilisée dans le chat YouTube (contraintes de longueur). */
export function messageYouTube(reponse: string): string {
  const propre = reponse.replace(/\s+/g, " ").trim();
  const court = propre.length > 190 ? `${propre.slice(0, 187)}...` : propre;
  return `${court} 👉 ${lienAchat()}`;
}

/** Vérifie qu'un code pays est connu (23 SasPay + reste du monde). */
export function paysExiste(code: string): boolean {
  return paysMonde(code) !== undefined;
}

/** Texte marketing court des deux univers (utilisé par les emails). */
export function deuxUniversTexte(): string {
  return [
    `La Boutique : ${KITS_METIERS.length} kits métiers (dont Autre métier), paiement unique en FCFA.`,
    `Studio Agence : forfaits Starter 390 / Business 890 / Scale 1 790 MAD/mois (annuel −20 %), 3 agents ouverts (chatbot site, cerveau d'entreprise, prospection B2B), essai 7 jours, sans engagement ; Instagram/WhatsApp en liste d'attente VIP.`,
    `Secteurs : ${SECTEURS.map((s) => s.label).join(", ")}.`,
    `Offre la plus choisie : ${libelleOffre("pack")} à ${formaterFcfa(OFFRES.pack.prixFcfa)}.`,
  ].join("\n");
}

// ============================================================================
//  Passerelle IA commune — DeepSeek (raisonnement) et Gemini (rédaction).
//  Tous les modèles sont configurables par secret, avec des valeurs par défaut.
// ============================================================================

export {};

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const ATTENTES_RETRY_MS = [800, 2000];

// Phase 4 — routage par fonctionnalité : OpenRouter est l'API principale,
// DeepSeek direct le secours. Chaque tâche a son modèle par défaut (les moins
// chers fiables constatés le 17/12/2026) et peut être surchargée par secret :
//   OPENROUTER_MODEL_<TACHE> (ex. OPENROUTER_MODEL_KIT_LIVRE)
//   DEEPSEEK_MODEL_<TACHE>   (ex. DEEPSEEK_MODEL_CV)
const MODELES_OPENROUTER: Record<string, string> = {
  default: "openai/gpt-oss-20b",
  chat: "openai/gpt-oss-20b",
  awa: "openai/gpt-oss-20b",
  cv: "openai/gpt-oss-20b",
  prospection: "openai/gpt-oss-20b",
  kit_strategie: "openai/gpt-oss-20b",
  kit_livre: "google/gemini-2.5-flash-lite",
  kit_prompts: "openai/gpt-oss-20b",
  kit_sheet: "openai/gpt-oss-20b",
  video: "openai/gpt-oss-20b",
  telegram: "openai/gpt-oss-20b",
  whatsapp: "openai/gpt-oss-20b",
  instagram: "openai/gpt-oss-20b",
};
function cleTache(tache: string): string {
  return String(tache || "default").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}
export function modeleOpenRouter(tache = "default"): string {
  return Deno.env.get("OPENROUTER_MODEL_" + cleTache(tache)) || Deno.env.get("OPENROUTER_MODEL") || MODELES_OPENROUTER[tache] || MODELES_OPENROUTER.default;
}
export function modeleDeepSeek(tache = "default"): string {
  return Deno.env.get("DEEPSEEK_MODEL_" + cleTache(tache)) || Deno.env.get("DEEPSEEK_MODEL") || "deepseek-chat";
}

/**
 * Appel réseau IA avec réessai automatique sur 429/5xx et erreurs réseau.
 * Indispensable quand plusieurs générations tournent en parallèle.
 */
async function fetchIA(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  libelle: string,
): Promise<Response> {
  let derniereErreur: unknown = null;
  for (let tentative = 0; tentative < 3; tentative++) {
    try {
      const reponse = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if ((reponse.status === 429 || reponse.status >= 500) && tentative < 2) {
        await new Promise<void>((resolve) => setTimeout(resolve, ATTENTES_RETRY_MS[tentative]));
        continue;
      }
      return reponse;
    } catch (erreur) {
      derniereErreur = erreur;
      if (tentative < 2) {
        await new Promise<void>((resolve) => setTimeout(resolve, ATTENTES_RETRY_MS[tentative]));
      }
    }
  }
  throw new Error(
    `${libelle} injoignable : ${
      derniereErreur instanceof Error ? derniereErreur.message : String(derniereErreur)
    }`,
  );
}

export interface OptionsIA {
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  systeme?: string;
  /** Délai maximum de l'appel réseau (ms). Défaut : 150 s (DeepSeek), 180 s (Gemini). */
  timeoutMs?: number;
  /** Modèle explicite (sinon variable d'environnement / défaut). */
  modele?: string;
  /** Clé BYOK fournie par le client (sinon variable d'environnement). */
  cle?: string;
  /** Fonctionnalité (chat, awa, cv, kit_livre, prospection, telegram…) pour le routage du modèle. */
  tache?: string;
}

/** Appel DeepSeek direct (chat) — utilisé comme secours d'OpenRouter. */
export async function appelDeepSeekDirect(prompt: string, options: OptionsIA = {}): Promise<string> {
  const cle = (options.cle ?? "").trim() || Deno.env.get("DEEPSEEK_API_KEY");
  if (!cle) throw new Error("DEEPSEEK_API_KEY n'est pas configurée.");

  const messages: Array<Record<string, string>> = [];
  if (options.systeme) messages.push({ role: "system", content: options.systeme });
  messages.push({ role: "user", content: prompt });

  const reponse = await fetchIA(DEEPSEEK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cle}` },
    body: JSON.stringify({
      model: options.modele ?? modeleDeepSeek(options.tache || "default"),
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 4096,
      messages,
      ...(options.json ? { response_format: { type: "json_object" } } : {}),
    }),
  }, options.timeoutMs ?? 150_000, "DeepSeek");

  if (!reponse.ok) {
    const detail = await reponse.text();
    throw new Error(`DeepSeek a renvoyé ${reponse.status} : ${detail.slice(0, 300)}`);
  }

  const donnees = await reponse.json();
  const contenu = donnees?.choices?.[0]?.message?.content;
  if (!contenu) throw new Error("Réponse DeepSeek vide.");
  return String(contenu);
}

/**
 * Appel OpenRouter (OpenAI-compatible) — secours économique de DeepSeek.
 * Modèle par défaut : OPENROUTER_MODEL (openai/gpt-oss-20b, le moins cher fiable constaté).
 * Le client_secret reste côté Edge ; aucune clé côté navigateur.
 */
export async function appelOpenRouter(prompt: string, options: OptionsIA = {}): Promise<string> {
  const cle = (options.cle ?? "").trim() || (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
  if (!cle) throw new Error("OPENROUTER_API_KEY n'est pas configurée.");
  const modele = options.modele ?? modeleOpenRouter(options.tache || "default");
  const messages: Array<Record<string, string>> = [];
  if (options.systeme) messages.push({ role: "system", content: options.systeme });
  messages.push({ role: "user", content: prompt });
  const base = {
    model: modele,
    temperature: options.temperature ?? 0.7,
    max_tokens: options.maxTokens ?? 4096,
    messages,
  };
  const entetes = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${cle}`,
    "HTTP-Referer": "https://e-booklive.offboard-hub.com",
    "X-Title": "e-booklive",
  };
  let reponse = await fetchIA(OPENROUTER_URL, {
    method: "POST",
    headers: entetes,
    body: JSON.stringify({ ...base, ...(options.json ? { response_format: { type: "json_object" } } : {}) }),
  }, options.timeoutMs ?? 90_000, "OpenRouter");
  // Certains modèles économiques refusent response_format : on réessaie sans.
  if (options.json && (reponse.status === 400 || reponse.status === 422)) {
    reponse = await fetchIA(OPENROUTER_URL, {
      method: "POST",
      headers: entetes,
      body: JSON.stringify(base),
    }, options.timeoutMs ?? 90_000, "OpenRouter");
  }
  if (!reponse.ok) {
    const detail = await reponse.text();
    throw new Error(`OpenRouter a renvoyé ${reponse.status} : ${detail.slice(0, 300)}`);
  }
  const donnees = await reponse.json();
  const contenu = donnees?.choices?.[0]?.message?.content;
  if (!contenu || !String(contenu).trim()) throw new Error("Réponse OpenRouter vide.");
  return String(contenu);
}

/**
 * Routage principal : OpenRouter (modèle de la fonctionnalité) puis DeepSeek direct en secours.
 * La clé BYOK DeepSeek n'est jamais envoyée à OpenRouter : OpenRouter utilise la clé
 * plateforme ; le secours DeepSeek utilise la clé BYOK si fournie, sinon la clé plateforme.
 */
export async function appelDeepSeek(prompt: string, options: OptionsIA = {}): Promise<string> {
  const tache = options.tache || "default";
  const optionsOpenRouter: OptionsIA = { ...options, modele: modeleOpenRouter(tache), tache };
  delete (optionsOpenRouter as { cle?: string }).cle;
  try {
    return await appelOpenRouter(prompt, optionsOpenRouter);
  } catch (erreurOpenRouter) {
    console.error(`IA ${tache} : OpenRouter indisponible, bascule DeepSeek :`, erreurOpenRouter);
    return await appelDeepSeekDirect(prompt, { ...options, modele: modeleDeepSeek(tache), tache });
  }
}

/** Appel Gemini (generateContent) — renvoie le texte concaténé. */
export async function appelGemini(prompt: string, options: OptionsIA = {}): Promise<string> {
  const cle = (options.cle ?? "").trim() || (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (!cle) throw new Error("GEMINI_API_KEY n'est pas configurée.");
  const modele = options.modele ?? Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash";

  const reponse = await fetchIA(
    `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent?key=${cle}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.85,
          maxOutputTokens: options.maxTokens ?? 8192,
          ...(options.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
    },
    options.timeoutMs ?? 180_000,
    "Gemini",
  );

  if (!reponse.ok) {
    const detail = await reponse.text();
    throw new Error(`Gemini a renvoyé ${reponse.status} : ${detail.slice(0, 300)}`);
  }

  const donnees = await reponse.json();
  const morceaux = donnees?.candidates?.[0]?.content?.parts ?? [];
  const texte = morceaux.map((partie: { text?: string }) => partie.text ?? "").join("");
  if (!texte.trim()) throw new Error("Réponse Gemini vide.");
  return texte;
}



/** Retire les fences Markdown et isole le premier objet JSON exploitable. */
export function extraireJson<T>(texte: string): T {
  let propre = (texte ?? "").trim();
  propre = propre.replace(/^```(?:json|html)?/i, "").replace(/```$/i, "").trim();

  try {
    return JSON.parse(propre) as T;
  } catch {
    const debut = propre.indexOf("{");
    const fin = propre.lastIndexOf("}");
    if (debut >= 0 && fin > debut) {
      const candidat = propre.slice(debut, fin + 1);
      try {
        return JSON.parse(candidat) as T;
      } catch {
        const repare = candidat.replace(/,\s*$/, "") + "}";
        return JSON.parse(repare) as T;
      }
    }
    throw new Error("Impossible d'interpréter la réponse JSON de l'IA.");
  }
}

/** Nettoie le HTML produit par un modèle (fences, préambules). */
export function nettoyerHtml(texte: string): string {
  let html = (texte ?? "").trim();
  html = html.replace(/^```(?:html)?/i, "").replace(/```$/i, "").trim();
  const debut = html.toLowerCase().indexOf("<!doctype");
  if (debut > 0) html = html.slice(debut);
  return html;
}

/** Extrait le premier objet texte d'une réponse Gemini (sécurisé). */
export function premierTexte(donnees: Record<string, unknown>): string {
  const candidats = (donnees?.candidates as Array<Record<string, unknown>>) ?? [];
  const morceaux = (candidats[0]?.content as { parts?: Array<{ text?: string }> })?.parts ?? [];
  return morceaux.map((p) => p.text ?? "").join("");
}

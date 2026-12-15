// ============================================================================
//  whatsapp-webhook — webhook WhatsApp Cloud API pour e-booklive.
//
//  GET  : vérification Meta (hub.mode / hub.verify_token / hub.challenge).
//  POST : reçoit les messages, demande une réponse à Awa (même moteur que le
//         site) et renvoie la réponse via l'API WhatsApp Cloud.
//
//  Secrets attendus :
//    WHATSAPP_VERIFY_TOKEN        (obligatoire pour la vérification Meta)
//    WHATSAPP_ACCESS_TOKEN        (token permanent Meta — envoi des réponses)
//    WHATSAPP_PHONE_NUMBER_ID     (ID du numéro expéditeur WhatsApp Business)
//    WHATSAPP_APP_SECRET          (optionnel — validation X-Hub-Signature-256)
//    WHATSAPP_API_VERSION         (optionnel, défaut v20.0)
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { repondreAssistant, type MessageHistorique } from "../_shared/assistant.ts";

const API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v20.0";

/// Les jetons copiés depuis Meta contiennent parfois des caractères invisibles
/// (U+2069, espaces insécables…). On ne garde que l'ASCII imprimable.
function envPropre(noms: string[]): string {
  for (const nom of noms) {
    const brut = Deno.env.get(nom) ?? "";
    const propre = brut.replace(/[^\x21-\x7E]/g, "").trim();
    if (propre) return propre;
  }
  return "";
}

function idWhatsApp(): string {
  return envPropre([
    "ID_WHATSAPP_NUMBER",
    "ID_WHATSAPP",
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_PHONE_ID",
    "WHATSAPP_PHONE_NUMBER",
  ]).replace(/\D/g, "");
}

function jetonWhatsApp(): string {
  return envPropre([
    "API_TOKEN_WHATSAPP",
    "WHATSAPP_ACCESS_TOKEN",
    "WHATSAPP_TOKEN",
    "WHATSAPP_API_TOKEN",
  ]);
}

interface MessageWhatsApp {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
}

function egaux(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signatureValide(req: Request, brut: string): Promise<boolean> {
  const secret = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
  if (!secret) return true; // Pas de secret configuré : on laisse Meta gérer.
  const entete = req.headers.get("x-hub-signature-256") ?? "";
  if (!entete.startsWith("sha256=")) return false;
  const cle = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(brut));
  const hex = Array.from(new Uint8Array(signature))
    .map((octet) => octet.toString(16).padStart(2, "0"))
    .join("");
  return egaux(entete.slice("sha256=".length), hex);
}

async function envoyerWhatsApp(destinataire: string, texte: string): Promise<boolean> {
  const token = jetonWhatsApp();
  const phoneId = idWhatsApp();
  if (!token || !phoneId) {
    console.log("whatsapp-webhook : token/phone id absents — réponse non envoyée.");
    return false;
  }
  const reponse = await fetch(`https://graph.facebook.com/${API_VERSION}/${phoneId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: destinataire,
      type: "text",
      text: { preview_url: true, body: texte.slice(0, 4096) },
    }),
  });
  if (!reponse.ok) {
    console.error("whatsapp-webhook : envoi échoué", reponse.status, (await reponse.text()).slice(0, 300));
    return false;
  }
  return true;
}

async function repondreMessage(numero: string, texte: string): Promise<string> {
  const conversationId = `wa:${numero}`;
  let historique: MessageHistorique[] = [];
  let question = texte;
  try {
    const admin = adminClient();
    // Lien WhatsApp d'un Studio : [room:xxxx] → Awa répond avec la fiche et
    // la Vitrine du vendeur concerné.
    const roomMatch = texte.match(/\[room:([A-Za-z0-9_-]{6,80})\]/);
    const roomId = roomMatch ? roomMatch[1] : null;
    if (roomId) {
      const { data: session } = await admin
        .from("studio_live_sessions")
        .select("titre, fiche_produit, vitrine")
        .eq("room_id", roomId)
        .maybeSingle();
      if (session) {
        const fiche = JSON.stringify(session.fiche_produit ?? {}).slice(0, 1200);
        const vitrine = JSON.stringify(session.vitrine ?? []).slice(0, 1200);
        question =
          `Contexte vendeur du Studio Live "${session.titre ?? "e-booklive"}" : ` +
          `fiche produit ${fiche} ; Vitrine Miroir ${vitrine}. ` +
          `Utilise ces informations et recopie exactement les liens fournis. ` +
          `Question du client : ${texte}`;
      }
    }
    const { data } = await admin
      .from("site_assistant_messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(8);
    historique = (data ?? [])
      .slice()
      .reverse()
      .map((ligne: { role: string; content: string }) => ({
        role: ligne.role === "assistant" ? "assistant" : "user",
        content: ligne.content,
      }));
    const reponse = await repondreAssistant(question, historique, "awa");
    await admin.from("site_assistant_messages").insert([
      { conversation_id: conversationId, channel: "whatsapp", role: "user", content: texte },
      { conversation_id: conversationId, channel: "whatsapp", role: "assistant", content: reponse.reply },
    ]);
    return reponse.reply;
  } catch (e) {
    console.error("whatsapp-webhook : Awa indisponible", e);
    return "Je suis Awa, l’assistante e-booklive. Un instant, je n’arrive pas à répondre. Réessayez ou écrivez-nous sur le site e-booklive.";
  }
}

function lireTexte(message: MessageWhatsApp): string {
  return (
    message.text?.body ??
    message.button?.text ??
    message.interactive?.button_reply?.title ??
    message.interactive?.list_reply?.title ??
    ""
  ).trim();
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);

  // Vérification du webhook par Meta.
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const jeton = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge");
    const attendu = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "";
    if (mode === "subscribe" && attendu && egaux(jeton, attendu) && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    if (!mode) {
      return json({
        success: true,
        service: "whatsapp-webhook",
        verification: "GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…",
        envoi_configure: !!(jetonWhatsApp() && idWhatsApp()),
      });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") return json({ success: false, error: "Méthode non autorisée." }, 405);

  let brut = "";
  let payload: Record<string, unknown>;
  try {
    brut = await req.text();
    if (!(await signatureValide(req, brut))) {
      return new Response("Signature invalide", { status: 401 });
    }
    payload = JSON.parse(brut) as Record<string, unknown>;
  } catch {
    return new Response("Requête invalide", { status: 400 });
  }

  try {
    const entries = (payload.entry ?? []) as Array<Record<string, unknown>>;
    for (const entry of entries) {
      const changes = (entry.changes ?? []) as Array<Record<string, unknown>>;
      for (const change of changes) {
        const value = (change.value ?? {}) as Record<string, unknown>;
        const messages = (value.messages ?? []) as MessageWhatsApp[];
        const contacts = (value.contacts ?? []) as Array<Record<string, unknown>>;
        const nomContact = String(
          (contacts[0]?.profile as Record<string, unknown> | undefined)?.name ?? "",
        );

        for (const message of messages) {
          const numero = String(message.from ?? "").replace(/\D/g, "");
          if (!numero) continue;
          const texte = lireTexte(message);
          const demande =
            texte ||
            (message.type === "image"
              ? "[image reçue]"
              : message.type === "audio"
              ? "[audio reçu]"
              : "[message non texte]");
          console.log(`whatsapp-webhook : message de ${numero} (${nomContact || "inconnu"})`);
          const reponse = await repondreMessage(numero, demande);
          await envoyerWhatsApp(numero, reponse);
        }
      }
    }
    // Meta exige un 200 rapide, même si un message a échoué.
    return json({ success: true });
  } catch (e) {
    console.error("whatsapp-webhook :", e);
    return json({ success: true });
  }
});

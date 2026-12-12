// ============================================================================
//  ebook-maroc-verify — vérifie le paiement YouCan puis envoie le livre PDF
//  corrigé par email (Resend), depuis un stockage Supabase privé.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { adminClient } from "../_shared/supabase.ts";
import { transactionYoucanPayee, transactionYoucanPourCommande } from "../_shared/youcan.ts";

const SECRET = Deno.env.get("EBOOK_MAROC_SECRET") ?? "";
const BUCKET = "ebooks";
const CHEMIN_PDF = "maroc/anglais-daridja.pdf";

interface Payload {
  orderId: string;
  livre: string;
  email: string;
  prenom: string;
  nom?: string;
  montant: number;
  devise: string;
  ts: number;
}

function base64urlDecode(texte: string): Uint8Array {
  try {
    const normalise = texte.replace(/-/g, "+").replace(/_/g, "/");
    const padding = normalise.length % 4 ? "=".repeat(4 - (normalise.length % 4)) : "";
    const binaire = atob(normalise + padding);
    return Uint8Array.from(binaire, (c) => c.charCodeAt(0));
  } catch {
    throw new Error("Lien de livraison invalide.");
  }
}

function base64url(bytes: Uint8Array): string {
  let texte = "";
  for (const octet of bytes) texte += String.fromCharCode(octet);
  return btoa(texte).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function verifierToken(token: string): Promise<Payload> {
  if (!SECRET) throw new Error("EBOOK_MAROC_SECRET non configurée.");
  const [corps, signature] = token.split(".");
  if (!corps || !signature) throw new Error("Lien de livraison invalide.");
  const encoder = new TextEncoder();
  const cle = await crypto.subtle.importKey(
    "raw",
    encoder.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valide = await crypto.subtle.verify(
    "HMAC",
    cle,
    base64urlDecode(signature),
    encoder.encode(corps),
  );
  if (!valide) throw new Error("Lien de livraison invalide.");
  const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(corps))) as Payload;
  if (!payload.orderId || !payload.email) throw new Error("Lien de livraison incomplet.");
  if (Date.now() - Number(payload.ts) > 48 * 60 * 60 * 1000) {
    throw new Error("Ce lien de livraison a expiré. Contactez le support.");
  }
  return payload;
}

function emailHtml(payload: Payload): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"></head>
<body style="margin:0;background:#090d16;color:#f4efe6;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:30px 20px">
    <div style="font-size:18px;font-weight:800;color:#e7b84b;margin-bottom:18px">E-BOOKLIVE · EBOOK MAROC</div>
    <h1 style="font-size:24px;margin:0 0 10px">Merci ${payload.prenom}, votre livre est prêt 🎉</h1>
    <p style="font-size:14px;line-height:1.7;color:#b9c3d3">
      Votre paiement a bien été confirmé. Vous trouverez votre livre PDF
      <strong style="color:#f4efe6">Apprendre l’anglais avec Darija</strong>
      en pièce jointe de cet email.
    </p>
    <div style="background:#111827;border:1px solid #2b3a4f;border-radius:14px;padding:16px;margin:20px 0">
      <p style="margin:0 0 6px;color:#e7b84b;font-size:11px;font-weight:700">VOTRE COMMANDE</p>
      <p style="margin:0;color:#e8edf5;font-size:13px">${payload.orderId}<br>39 DH · PDF · 30 pages</p>
    </div>
    <p style="font-size:12px;line-height:1.6;color:#8ea0b8">
      Conservez cet email : le PDF est votre exemplaire personnel.
      Une question ? Répondez simplement à cet email.
    </p>
    <p style="font-size:11px;color:#64748b;margin-top:24px">© e-booklive · Ebook Maroc</p>
  </div>
</body></html>`;
}

function base64(bytes: Uint8Array): string {
  let texte = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    texte += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(texte);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  try {
    const corps = (await req.json().catch(() => ({}))) as { token?: string };
    const token = String(corps.token ?? "").trim();
    if (!token) return erreur("Lien de livraison manquant.");

    const payload = await verifierToken(token);
    const transaction = await transactionYoucanPourCommande(payload.orderId);
    if (!transaction) {
      return json({
        success: false,
        paid: false,
        message: "Paiement introuvable. Si vous venez de payer, réessayez dans une minute.",
      });
    }
    if (!transactionYoucanPayee(transaction.statut)) {
      return json({
        success: false,
        paid: false,
        statut: transaction.statut,
        message: "Le paiement n’est pas encore confirmé.",
      });
    }

    const admin = adminClient();
    const { data: fichier, error: erreurFichier } = await admin.storage
      .from(BUCKET)
      .download(CHEMIN_PDF);
    if (erreurFichier || !fichier) {
      throw new Error(`PDF indisponible : ${erreurFichier?.message ?? "fichier absent"}`);
    }
    const octets = new Uint8Array(await fichier.arrayBuffer());

    const cle = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RESEND_FROM_EMAIL") ??
      "e-booklive <bonjour@e-booklive.offboard-hub.com>";
    if (!cle) throw new Error("RESEND_API_KEY non configurée.");

    const reponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.email],
        subject: `Votre livre Ebook Maroc est prêt — ${payload.prenom}`,
        html: emailHtml(payload),
        attachments: [{
          filename: "Apprendre-l-anglais-avec-Darija.pdf",
          content: base64(octets),
        }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const donnees = await reponse.json().catch(() => ({}));
    if (!reponse.ok) {
      return erreur(donnees?.message ?? `Resend HTTP ${reponse.status}`, 502);
    }

    return json({
      success: true,
      paid: true,
      email_envoye: true,
      message: "Votre livre a été envoyé par email.",
    });
  } catch (e) {
    console.error("ebook-maroc-verify :", e);
    const message = e instanceof Error ? e.message : "Livraison impossible.";
    const statut = /invalide|incomplet|expiré/i.test(message) ? 400 : 500;
    return erreur(message, statut);
  }
});

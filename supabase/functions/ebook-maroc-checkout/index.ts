// ============================================================================
//  ebook-maroc-checkout — paiement YouCan Pay du livre Maroc (39 DH).
//  Le PDF est livré par email après vérification du paiement.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { SITE_URL } from "../_shared/config.ts";
import { clePubliqueYoucan, tokeniserYoucan } from "../_shared/youcan.ts";

interface Corps {
  email?: string;
  prenom?: string;
  nom?: string;
}

const PRIX_MAD = 39;
const SECRET = Deno.env.get("EBOOK_MAROC_SECRET") ?? "";
const LIVRE = "anglais-daridja";

function base64url(bytes: Uint8Array): string {
  let texte = "";
  for (const octet of bytes) texte += String.fromCharCode(octet);
  return btoa(texte).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signer(payload: Record<string, unknown>): Promise<string> {
  if (!SECRET) throw new Error("EBOOK_MAROC_SECRET non configurée.");
  const encoder = new TextEncoder();
  const corps = base64url(encoder.encode(JSON.stringify(payload)));
  const cle = await crypto.subtle.importKey(
    "raw",
    encoder.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", cle, encoder.encode(corps));
  return `${corps}.${base64url(new Uint8Array(signature))}`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  try {
    const corps = (await req.json().catch(() => ({}))) as Corps;
    const email = String(corps.email ?? "").trim().toLowerCase().slice(0, 160);
    const prenom = String(corps.prenom ?? "").trim().slice(0, 50);
    const nom = String(corps.nom ?? "").trim().slice(0, 70);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return erreur("Renseignez un email valide.");
    }
    if (prenom.length < 2) return erreur("Renseignez votre prénom.");

    const orderId = `ebook-${crypto.randomUUID()}`;
    const base = SITE_URL.replace(/\/$/, "");
    const token = await signer({
      orderId,
      livre: LIVRE,
      email,
      prenom,
      nom,
      montant: PRIX_MAD,
      devise: "MAD",
      ts: Date.now(),
    });
    const successUrl = `${base}/ebook-maroc/merci?ebook=${encodeURIComponent(token)}`;
    const errorUrl = `${base}/ebook-maroc?ebook_error=1`;

    const tokenPaiement = await tokeniserYoucan({
      montant: PRIX_MAD,
      devise: "MAD",
      orderId,
      successUrl,
      errorUrl,
    });
    const checkoutUrl = `${base}/youcanpay.html?token=${encodeURIComponent(tokenPaiement.tokenId)}` +
      `&key=${encodeURIComponent(clePubliqueYoucan())}&order=${encodeURIComponent(orderId)}`;

    return json({
      success: true,
      order_id: orderId,
      checkout_url: checkoutUrl,
      montant: PRIX_MAD,
      devise: "MAD",
      livre: LIVRE,
    });
  } catch (e) {
    console.error("ebook-maroc-checkout :", e);
    return erreur("Paiement indisponible pour le moment.", 502);
  }
});

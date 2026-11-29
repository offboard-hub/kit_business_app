// ============================================================================
//  publier-temoignage — recueil des problèmes d'entrepreneurs déjà lancés.
//  Le message est modéré avant publication (statut EN_ATTENTE).
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, erreur, json } from "../_shared/cors.ts";
import { paysParCode } from "../_shared/config.ts";
import { adminClient, utilisateurCourant } from "../_shared/supabase.ts";

interface Corps {
  prenom?: string;
  email?: string;
  pays_code?: string;
  metier_code?: string;
  metier_label?: string;
  anciennete?: string;
  message?: string;
  consent_publication?: boolean;
}

function nettoyer(valeur: unknown, max: number): string {
  return String(valeur ?? "").trim().slice(0, max);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return erreur("Méthode non autorisée.", 405);

  try {
    const corps = (await req.json().catch(() => ({}))) as Corps;
    const prenom = nettoyer(corps.prenom, 60);
    const pays = paysParCode(nettoyer(corps.pays_code, 2));
    const metierCode = nettoyer(corps.metier_code, 40).toLowerCase();
    const metierLabel = nettoyer(corps.metier_label, 100);
    const email = nettoyer(corps.email, 160).toLowerCase();
    const message = nettoyer(corps.message, 1200);
    const anciennete = nettoyer(corps.anciennete, 40) || "non précisé";

    if (prenom.length < 2) return erreur("Renseignez votre prénom.");
    if (!pays) return erreur("Choisissez votre pays.");
    if (!metierCode) return erreur("Choisissez votre métier.");
    if (message.length < 20) {
      return erreur("Décrivez votre problème en quelques phrases (20 caractères minimum).");
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return erreur("L'email est invalide.");
    }

    const utilisateur = await utilisateurCourant(req);
    const admin = adminClient();
    const { error } = await admin.from("entrepreneur_stories").insert({
      prenom,
      email: email || null,
      pays_code: pays.code,
      pays_label: pays.nom,
      metier_code: metierCode,
      metier_label: metierLabel || metierCode,
      anciennete,
      message,
      consent_publication: corps.consent_publication === true,
      statut: "EN_ATTENTE",
    });
    if (error) throw new Error(error.message);

    return json({
      success: true,
      statut: "EN_ATTENTE",
      user_id: utilisateur?.id ?? null,
      message: "Merci. Votre retour est bien reçu et sera relu avant publication.",
    });
  } catch (erreurInterne) {
    console.error("publier-temoignage :", erreurInterne);
    return erreur("Impossible d'enregistrer votre message pour le moment.", 500);
  }
});

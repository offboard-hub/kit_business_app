// ============================================================================
//  SITE VITRINE DE SECOURS — template complet, crédible, sans fausse preuve.
//  Utilisé quand l'IA dépasse le délai ou échoue : le client reçoit malgré
//  tout un site soigné, avec ses offres, ses moyens de paiement et WhatsApp.
// ============================================================================

import type { ProfilBook } from "./book-types.ts";

export interface OffreSite {
  titre: string;
  prix: number;
  description?: string;
}

export interface MetaSite {
  nomProjet: string;
  metier: string;
  pays: string;
  devise: string;
  whatsapp: string;
  probleme?: string | null;
  cas?: "lancement" | "activite_existante";
}

function e(valeur: unknown): string {
  return String(valeur ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function prix(valeur: number, devise: string): string {
  const code = (devise || "XOF").toUpperCase();
  const nombre = new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: code === "XOF" || code === "XAF" ? 0 : 2,
  }).format(valeur);
  const symbole = code === "XOF" || code === "XAF"
    ? "FCFA"
    : code === "MAD"
    ? "MAD"
    : code;
  return `${nombre} ${symbole}`;
}

function lienWhatsApp(whatsapp: string, message: string): string {
  const numero = (whatsapp ?? "").replace(/\D/g, "");
  return `https://wa.me/${numero}?text=${encodeURIComponent(message)}`;
}

function palette(metier: string): { fond: string; accent: string; doux: string } {
  const m = metier.toLowerCase();
  if (m.includes("restaurant") || m.includes("cuisine")) {
    return { fond: "#1b120c", accent: "#e0a458", doux: "#2a1c12" };
  }
  if (m.includes("beauté") || m.includes("beaute") || m.includes("coiffure")) {
    return { fond: "#1a1220", accent: "#d8a7c4", doux: "#281a30" };
  }
  if (m.includes("contenu") || m.includes("créateur") || m.includes("createur")) {
    return { fond: "#0e1626", accent: "#6ee7b7", doux: "#152238" };
  }
  if (m.includes("commerce") || m.includes("boutique") || m.includes("marché")) {
    return { fond: "#121a12", accent: "#f0c75e", doux: "#1b281b" };
  }
  return { fond: "#0d1522", accent: "#e7b84b", doux: "#152238" };
}

export function construireSiteSecours(
  profil: ProfilBook,
  meta: MetaSite,
  offres: OffreSite[],
): string {
  const couleurs = palette(meta.metier || profil.activite);
  const wa = profil.whatsapp_clean || meta.whatsapp.replace(/\D/g, "");
  const paiements = profil.paiements_locaux.length
    ? profil.paiements_locaux
    : ["Paiement à confirmer sur WhatsApp"];
  const probleme = meta.probleme?.trim() || profil.probleme_principal?.trim() || "";
  const cas2 = meta.cas === "activite_existante" || profil.cas_client === "activite_existante";
  const messageGeneral = `Bonjour, je viens de votre site ${meta.nomProjet}. Je souhaite avoir plus d'informations.`;

  const cartes = offres.map((offre, index) => {
    const texte = `Bonjour, je souhaite commander : ${offre.titre} (${prix(offre.prix, meta.devise)}).`;
    return `<!-- PRODUIT ${index + 1} : remplacez le titre, la description et le prix ci-dessous -->
    <article class="offre${index === 1 ? " offre-mise" : ""}" data-produit="${index + 1}">
      <div class="offre-tete">
        <span class="offre-num">0${index + 1}</span>
        ${index === 1 ? '<span class="badge">Le plus choisi</span>' : ""}
      </div>
      <h3>${e(offre.titre)}</h3>
      <p>${e(offre.description ?? "Une solution concrète, adaptée à votre activité.")}</p>
      <div class="prix">${e(prix(offre.prix, meta.devise))}</div>
      <a class="btn btn-clair" href="${lienWhatsApp(wa, texte)}" target="_blank" rel="noopener">Commander sur WhatsApp</a>
    </article>`;
  }).join("");

  const paiementHtml = paiements.map((p) => `<span class="puce">${e(p)}</span>`).join("");
  const waPrincipal = lienWhatsApp(wa, messageGeneral);

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(meta.nomProjet)} — ${e(meta.metier)} à ${e(meta.pays)}</title>
<meta name="description" content="${e(meta.nomProjet)} : ${e(meta.metier)} à ${e(meta.pays)}. Offres, paiement et contact WhatsApp.">
<meta property="og:title" content="${e(meta.nomProjet)}">
<meta property="og:description" content="${e(meta.metier)} à ${e(meta.pays)}. Découvrez les offres et commandez sur WhatsApp.">
<style>
  :root{
    --fond:${couleurs.fond};--accent:${couleurs.accent};--doux:${couleurs.doux};
    --texte:#f7f2e8;--muted:#b9b3a8;--ligne:rgba(255,255,255,.12);
  }
  *{box-sizing:border-box}
  html{scroll-behavior:smooth}
  body{margin:0;background:var(--fond);color:var(--texte);font-family:"Segoe UI",system-ui,Arial,sans-serif;line-height:1.6}
  a{color:inherit}
  .conteneur{width:min(1080px,92%);margin:0 auto}
  header{position:sticky;top:0;z-index:10;background:rgba(10,12,16,.88);backdrop-filter:blur(12px);border-bottom:1px solid var(--ligne)}
  .barre{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0}
  .marque{font-weight:900;font-size:18px;letter-spacing:-.02em}
  .marque span{color:var(--accent)}
  nav{display:flex;gap:18px;font-size:13px;color:var(--muted)}
  nav a{text-decoration:none}nav a:hover{color:var(--texte)}
  .btn{display:inline-block;border-radius:999px;padding:12px 18px;font-size:13px;font-weight:800;text-decoration:none;border:1px solid transparent}
  .btn-clair{background:var(--accent);color:#10141c}
  .btn-ligne{border-color:var(--ligne);color:var(--texte)}
  .hero{padding:72px 0 56px;position:relative;overflow:hidden}
  .hero:before{content:"";position:absolute;width:520px;height:520px;border-radius:50%;right:-180px;top:-220px;background:radial-gradient(circle,var(--accent),transparent 65%);opacity:.18}
  .sur{display:inline-flex;align-items:center;gap:8px;color:var(--accent);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin-bottom:16px}
  .sur:before{content:"";width:26px;height:2px;background:var(--accent)}
  h1{font-size:clamp(32px,5.2vw,58px);line-height:1.04;letter-spacing:-.04em;margin:0 0 18px;max-width:850px}
  h1 em{color:var(--accent);font-style:normal}
  .hero p{max-width:640px;color:var(--muted);font-size:16px;margin:0 0 26px}
  .actions{display:flex;flex-wrap:wrap;gap:10px}
  .bande{display:flex;flex-wrap:wrap;gap:8px;margin-top:28px}
  .puce{border:1px solid var(--ligne);border-radius:999px;padding:7px 11px;font-size:11px;color:var(--muted);background:rgba(255,255,255,.02)}
  section{padding:62px 0;border-top:1px solid var(--ligne)}
  .titre-section{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);font-weight:800;margin:0 0 8px}
  h2{font-size:clamp(25px,3.5vw,38px);letter-spacing:-.03em;line-height:1.1;margin:0 0 10px}
  .sous{color:var(--muted);max-width:650px;margin:0 0 28px}
  .grille{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
  .offre{border:1px solid var(--ligne);border-radius:18px;padding:22px;background:linear-gradient(180deg,rgba(255,255,255,.035),transparent)}
  .offre-mise{border-color:var(--accent);background:linear-gradient(180deg,var(--doux),transparent)}
  .offre-tete{display:flex;justify-content:space-between;align-items:center;margin-bottom:22px}
  .offre-num{font-size:11px;color:var(--muted);letter-spacing:.12em}
  .badge{font-size:9px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#10141c;background:var(--accent);border-radius:999px;padding:4px 8px}
  .offre h3{font-size:18px;margin:0 0 6px}
  .offre p{font-size:12.5px;color:var(--muted);min-height:42px;margin:0 0 18px}
  .prix{font-size:26px;font-weight:900;color:var(--accent);letter-spacing:-.03em;margin-bottom:14px}
  .offre .btn{display:block;text-align:center}
  .arguments{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
  .argument{border:1px solid var(--ligne);border-radius:14px;padding:18px;background:rgba(255,255,255,.02)}
  .argument strong{display:block;margin-bottom:5px;font-size:14px}
  .argument p{font-size:12px;color:var(--muted);margin:0}
  .processus{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;counter-reset:etape}
  .etape{border-top:2px solid var(--accent);padding-top:14px}
  .etape:before{counter-increment:etape;content:"0" counter(etape);font-size:11px;color:var(--accent);font-weight:900;letter-spacing:.1em}
  .etape h3{font-size:15px;margin:6px 0 4px}
  .etape p{font-size:12px;color:var(--muted);margin:0}
  .priorite{border-left:3px solid var(--accent);background:var(--doux);border-radius:0 14px 14px 0;padding:18px 20px;margin:0 0 28px}
  .priorite strong{display:block;color:var(--accent);font-size:11px;letter-spacing:.1em;text-transform:uppercase;margin-bottom:5px}
  details{border-bottom:1px solid var(--ligne);padding:15px 0}
  summary{cursor:pointer;font-weight:700;font-size:14px}
  details p{color:var(--muted);font-size:13px;margin:10px 0 0}
  .contact{display:grid;grid-template-columns:1.1fr .9fr;gap:24px;align-items:start}
  .carte-contact{border:1px solid var(--ligne);border-radius:18px;padding:24px;background:linear-gradient(145deg,var(--doux),transparent)}
  .carte-contact .btn{margin-top:8px}
  footer{padding:26px 0;border-top:1px solid var(--ligne);color:var(--muted);font-size:11px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .wa{position:fixed;right:18px;bottom:18px;z-index:20;width:52px;height:52px;border-radius:50%;background:#25d366;color:#07110b;display:grid;place-items:center;font-size:24px;text-decoration:none;box-shadow:0 12px 30px rgba(0,0,0,.35)}
  @media(max-width:860px){.grille,.arguments,.processus,.contact{grid-template-columns:1fr}nav{display:none}.hero{padding:48px 0 40px}section{padding:46px 0}.offre p{min-height:0}}
</style>
</head>
<body>
<!--
  ============================================================================
  À PERSONNALISER AVANT MISE EN LIGNE
  ----------------------------------------------------------------------------
  1. WhatsApp : recherchez le numéro "${e(wa)}" et remplacez-le par le vôtre.
  2. Produits  : cherchez "PRODUIT 1", "PRODUIT 2", "PRODUIT 3" plus bas.
     Pour chaque produit, modifiez le titre (h3), la description (p) et le prix
     (div class="prix"). Pour ajouter un produit, dupliquez un bloc <article>.
  3. Paiements : la liste est dans la section .bande. Gardez uniquement les
     moyens que vous acceptez réellement.
  4. Netlify : enregistrez ce fichier sous le nom index.html, placez-le seul
     dans un dossier, puis glissez ce dossier sur https://app.netlify.com/drop
  ============================================================================
-->
<header><div class="conteneur barre">
  <div class="marque">${e(meta.nomProjet)}<span>.</span></div>
  <nav><a href="#offres">Offres</a><a href="#pourquoi">Pourquoi nous</a><a href="#faq">FAQ</a><a href="#contact">Contact</a></nav>
  <a class="btn btn-clair" href="${waPrincipal}" target="_blank" rel="noopener">WhatsApp</a>
</div></header>

<main>
  <section class="hero"><div class="conteneur">
    <div class="sur">${e(meta.metier)} · ${e(meta.pays)}</div>
    <h1>${cas2 ? `Des solutions concrètes pour <em>faire grandir</em> votre activité.` : `Votre ${e(meta.metier.toLowerCase())}, <em>enfin structuré</em> pour vendre.`}</h1>
    <p>${cas2 ? `Vous avez déjà lancé ${e(meta.nomProjet)}. Nous vous aidons à traiter le vrai blocage : ${e(probleme || "clients, marges, organisation")}, avec des actions simples et mesurables.` : `${e(meta.nomProjet)} vous accompagne à ${e(meta.pays)} avec des offres claires, un paiement adapté et un contact direct sur WhatsApp.`}</p>
    <div class="actions">
      <a class="btn btn-clair" href="${waPrincipal}" target="_blank" rel="noopener">Parler de mon activité</a>
      <a class="btn btn-ligne" href="#offres">Voir les offres</a>
    </div>
    <div class="bande">${paiementHtml}<span class="puce">Réponse sur WhatsApp</span><span class="puce">Accompagnement local</span></div>
  </div></section>

  <section id="offres"><div class="conteneur">
    <p class="titre-section">Nos offres</p>
    <h2>Choisissez ce qui vous aide maintenant.</h2>
    <p class="sous">Des formats différents selon votre besoin. Les prix sont affichés en ${e(meta.devise)}.</p>
    <div class="grille">${cartes}</div>
  </div></section>

  <section id="pourquoi"><div class="conteneur">
    <p class="titre-section">Pourquoi nous</p>
    <h2>Du concret, pas des promesses.</h2>
    <div class="arguments">
      <div class="argument"><strong>Adapté à votre métier</strong><p>Chaque contenu part de ${e(meta.metier.toLowerCase())} et de ${e(meta.pays)}, pas d'un modèle générique.</p></div>
      <div class="argument"><strong>Un contact direct</strong><p>Vous échangez sur WhatsApp avant et après la commande. Pas de formulaire sans réponse.</p></div>
      <div class="argument"><strong>Des paiements que vous connaissez</strong><p>${paiements.map((p) => e(p)).join(" · ")}. Nous confirmons le moyen de paiement avec vous.</p></div>
    </div>
  </div></section>

  <section><div class="conteneur">
    <p class="titre-section">Comment ça marche</p>
    <h2>Simple, en trois étapes.</h2>
    <div class="processus">
      <div class="etape"><h3>Vous écrivez</h3><p>Vous décrivez votre besoin ou votre problème sur WhatsApp.</p></div>
      <div class="etape"><h3>Nous validons</h3><p>Nous confirmons l'offre, le prix et le mode de paiement.</p></div>
      <div class="etape"><h3>Vous recevez</h3><p>Vos contenus sont préparés et envoyés avec un lien de téléchargement.</p></div>
    </div>
  </div></section>

  ${cas2 && probleme ? `<section><div class="conteneur"><p class="titre-section">Votre priorité</p><h2>Le problème à traiter en premier.</h2><div class="priorite"><strong>Votre situation</strong>${e(probleme)}</div><p class="sous">Nous partons de ce blocage précis. Le plan d'action est construit autour de vos contraintes réelles, pas d'un programme standard.</p></div></section>` : ""}

  <section id="faq"><div class="conteneur">
    <p class="titre-section">Questions fréquentes</p>
    <h2>Avant de commander.</h2>
    <details><summary>Comment passer commande ?</summary><p>Cliquez sur « Commander sur WhatsApp ». Nous confirmons votre besoin, l'offre et le prix avant tout paiement.</p></details>
    <details><summary>Quels moyens de paiement acceptez-vous ?</summary><p>${paiements.map((p) => e(p)).join(" · ")}. Le moyen exact est confirmé sur WhatsApp selon votre pays.</p></details>
    <details><summary>Que se passe-t-il après le paiement ?</summary><p>Nous préparons vos contenus et vous recevez un lien de téléchargement. Un accompagnement WhatsApp reste disponible si vous avez une question.</p></details>
  </div></section>

  <section id="contact"><div class="conteneur contact">
    <div><p class="titre-section">Contact</p><h2>Parlons de votre activité.</h2><p class="sous">Décrivez votre situation en quelques lignes. Nous vous répondons directement sur WhatsApp.</p></div>
    <div class="carte-contact"><strong>${e(meta.nomProjet)}</strong><p style="color:var(--muted);font-size:12.5px">${e(meta.metier)} · ${e(meta.pays)}</p><a class="btn btn-clair" href="${waPrincipal}" target="_blank" rel="noopener">Écrire sur WhatsApp</a></div>
  </div></section>
</main>

<footer><div class="conteneur" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><span>© ${new Date().getFullYear()} ${e(meta.nomProjet)}</span><span>Site vitrine — informations à confirmer avec l'activité.</span></div></footer>
<a class="wa" href="${waPrincipal}" target="_blank" rel="noopener" aria-label="WhatsApp">✆</a>
</body></html>`;
}

// Edge Function Netlify : canonical / title / description par route publique.
// Corrige le fait que Flutter serve le même index.html pour /boutique, /guide, etc.
// @ts-nocheck

const BASE = "https://e-booklive.offboard-hub.com";

const pages = {
  "/": {
    title: "e-booklive — La Boutique & Studio Live",
    description:
      "Des kits business sur mesure pour votre métier et un studio live complet pour vendre en direct. Prix dans votre devise, SasPay ou YouCan Pay.",
  },
  "/boutique": {
    title: "La Boutique — kits business sur mesure | e-booklive",
    description:
      "Choisissez votre secteur et votre offre : livre 22 pages, prompts IA + scripts et Pack complet adaptés à votre métier et à votre pays.",
  },
  "/studio-live": {
    title: "Studio Live — régie live et chat IA | e-booklive",
    description:
      "Régie live professionnelle, co-animateur, chat IA commercial et Livre Guide. Essai gratuit 3 jours, puis 10 USD / 30 jours.",
  },
  "/guide": {
    title: "Guide & Tutoriel — commander, animer, vendre | e-booklive",
    description:
      "Le guide pas à pas pour choisir votre kit, ouvrir votre Studio Live et vendre en direct.",
  },
  "/faq": {
    title: "FAQ et aide | e-booklive",
    description:
      "Réponses aux questions fréquentes sur les kits business et le Studio Live e-booklive.",
  },
  "/contact": {
    title: "Contact et assistance | e-booklive",
    description:
      "Contactez e-booklive par email ou WhatsApp pour vos commandes, paiements et données personnelles.",
  },
  "/cgv": {
    title: "Conditions générales de vente | e-booklive",
    description:
      "Conditions de vente des kits business et du Studio Live e-booklive : prix, paiement, livraison et rétractation.",
  },
  "/confidentialite": {
    title: "Politique de confidentialité | e-booklive",
    description:
      "Comment e-booklive collecte, utilise et protège vos données personnelles.",
  },
  "/remboursement": {
    title: "Politique de remboursement | e-booklive",
    description:
      "Conditions et procédure de remboursement des kits et du Studio Live e-booklive.",
  },
  "/mentions-legales": {
    title: "Mentions légales | e-booklive",
    description:
      "Éditeur, hébergement, paiements et informations légales du site e-booklive.",
  },
};

export default async function handler(request, context) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const page = pages[path];
  const response = await context.next();

  if (!page) return response;
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;

  const canonical = `${BASE}${path === "/" ? "/" : path}`;

  return new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(page.title);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute("href", canonical);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", page.description);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute("content", canonical);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute("content", page.title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute("content", page.description);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute("content", page.title);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute("content", page.description);
      },
    })
    .transform(response);
}

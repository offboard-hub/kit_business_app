"""Studio Agence — CrewAI : création des playbooks des 5 agents IA.

Exécution :
  DEEPSEEK_API_KEY=... /opt/studio-agence/crewai-venv/bin/python /opt/studio-agence/crew_agents.py

Sortie : /opt/studio-agence/output/playbook_<agent>.md
"""
import os
import sys
from pathlib import Path

from crewai import Agent, Crew, LLM, Process, Task

OUT = Path("/opt/studio-agence/output")
OUT.mkdir(parents=True, exist_ok=True)
cle = os.environ.get("DEEPSEEK_API_KEY", "").strip()
if not cle:
    sys.exit("DEEPSEEK_API_KEY manquante")

llm = LLM(model="deepseek/deepseek-chat", base_url="https://api.deepseek.com", api_key=cle, temperature=0.55)

CONTEXTE = """Contexte : Studio Agence (e-booklive), agence d'agents IA et d'automatisation au Maroc et à l'international.
Offres : chatbot site web (vente/SAV), Instagram DM & commentaires, WhatsApp commercial/support (darija, COD, RDV),
prospection B2B e-mail (Resend/Gmail + Google Places), cerveau d'entreprise RAG (Telegram/web, PDF/tarifs/procédures).
Stack : n8n multi-tenant (un webhook, tenant_id), Supabase (tenants, agents, conversations, leads, knowledge), DeepSeek/Gemini, Meta WhatsApp Cloud API, Resend.
Packs : Essentiel 990 MAD/mois, Pro 1 990 MAD/mois, Agence 3 900 MAD/mois. Essai 7 jours.
Règles : BYOK (les clés restent au client), pas de promesse non tenue, relais humain, darija/français/arabe/anglais.
"""

AGENTS = [
    ("chatbot_site", "Chatbot site web", "Agent de vente et SAV intégré au site (widget)."),
    ("instagram_dm", "Instagram DM & commentaires", "Agent qui répond aux commentaires et qualifie en DM."),
    ("whatsapp", "WhatsApp commercial & support", "Agent qui vend, confirme les commandes COD et prend les RDV en darija/français."),
    ("prospection_b2b", "Prospection B2B e-mail", "Agent qui trouve des prospects locaux, personnalise les e-mails et gère les réponses."),
    ("cerveau_entreprise", "Cerveau d'entreprise RAG", "Agent interne qui répond à partir des PDF, tarifs et procédures, avec sources."),
]

agents = []
tasks = []
for key, nom, role in AGENTS:
    agent = Agent(
        role=f"{nom} — Studio Agence",
        goal=f"Concevoir le playbook opérationnel de l'agent {nom} pour un client PME au Maroc ou en Afrique francophone.",
        backstory=CONTEXTE + f"\nTu es expert du canal {nom}. Tu écris des consignes concrètes, testables, orientées résultat client.",
        llm=llm,
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=(
            f"Rédige le playbook complet de l'agent « {nom} » ({key}) en Markdown, en français, pour le Studio Agence.\n"
            "Structure obligatoire :\n"
            "1. Mission et résultat mesurable (1 phrase).\n"
            "2. Périmètre : ce que l'agent fait / ne fait pas.\n"
            "3. System prompt prêt à copier (300-450 mots, avec règles darija/français, prix uniquement dans la base, BYOK, relais humain).\n"
            "4. Scénarios réels (4) : question → réponse idéale → action (lead, RDV, commande, escalade).\n"
            "5. Garde-fous : données sensibles, hallucinations, promesses, opposition, consentement.\n"
            "6. 5 KPI de succès.\n"
            "7. 5 questions de test QA.\n"
            "Sois spécifique au marché marocain/africain (WhatsApp, mobile money, COD, livraison à moto) et évite les généralités."
        ),
        expected_output="Un playbook Markdown concret, prêt à intégrer dans une base de connaissances et un workflow n8n.",
        agent=agent,
        output_file=str(OUT / f"playbook_{key}.md"),
    )
    agents.append(agent)
    tasks.append(task)

crew = Crew(agents=agents, tasks=tasks, process=Process.sequential, verbose=False)
result = crew.kickoff()
for task in tasks:
    try:
        raw = getattr(task.output, "raw", None) or str(task.output)
    except Exception:
        raw = ""
    key = None
    for k, _nom, _role in AGENTS:
        if f"playbook_{k}" in str(task.output_file):
            key = k
            break
    if key and raw:
        (OUT / f"playbook_{key}.md").write_text(raw, encoding="utf-8")
print("CREW_OK", len(list(OUT.glob("playbook_*.md"))), "playbooks")

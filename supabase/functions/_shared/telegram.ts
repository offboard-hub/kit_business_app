// notifications Telegram admin — bot admin (@mon_agent_don_bot) et chat du .env
export interface TelegramResult { ok: boolean; status?: number; error?: string; message_id?: number; }

export function configTelegramAdmin() {
  const token = (Deno.env.get("ADMIN_TELEGRAM_BOT_TOKEN") ?? Deno.env.get("TELEGRAM_BOT_TOKEN") ?? Deno.env.get("TOKEN_BOT_TELEGRAM") ?? "").trim();
  const chat = (Deno.env.get("ADMIN_TELEGRAM_CHAT_ID") ?? "").trim();
  return { token, chat };
}

export async function envoyerTelegramAdmin(texte: string): Promise<TelegramResult> {
  const { token, chat } = configTelegramAdmin();
  if (!token || !chat) return { ok: false, error: "ADMIN_TELEGRAM_BOT_TOKEN ou ADMIN_TELEGRAM_CHAT_ID manquant." };
  try {
    const r = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: String(texte).slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(20_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, status: r.status, error: String(j?.description || `Telegram ${r.status}`).slice(0, 300) };
    return { ok: true, status: r.status, message_id: j?.result?.message_id };
  } catch (e) {
    return { ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 300) };
  }
}

export function cleCronValide(req: Request): boolean {
  const fournie = (req.headers.get("x-cron-key") ?? "").trim();
  if (!fournie) return false;
  const cles = [Deno.env.get("RESEARCH_API_KEY"), Deno.env.get("CRON_SECRET"), Deno.env.get("NOTIFY_SECRET")].map((x) => (x ?? "").trim()).filter(Boolean);
  return cles.some((c) => c === fournie);
}

export function dateMaroc(d = new Date()): { date: string; heure: number; debutUtc: string } {
  const maroc = new Date(d.getTime() + 60 * 60 * 1000); // Africa/Casablanca = UTC+1 (sans DST)
  const date = maroc.toISOString().slice(0, 10);
  const heure = maroc.getUTCHours();
  const debutUtc = new Date(Date.UTC(maroc.getUTCFullYear(), maroc.getUTCMonth(), maroc.getUTCDate()) - 60 * 60 * 1000).toISOString();
  return { date, heure, debutUtc };
}

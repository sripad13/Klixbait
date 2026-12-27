// Turns request details into a few coarse labels, so the raw details need not be kept.
export type Context = { device: string; browser: string; country?: string; city?: string; lat?: number; lng?: number; tz?: string };
export type Source = { source?: string; kind?: "ai" | "search" | "social" | "referral" | "campaign"; campaign?: string };

// Cubot makes phones.
const BOT = /(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|python-|curl\/|wget|monitor/i;
export const isBot = (ua: string) => !ua || BOT.test(ua);

export function context(ua: string, cf?: Record<string, unknown>): Context {
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? "tablet" : /Mobi|iPhone/i.test(ua) ? "mobile" : "desktop";
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Other";
  const text = (v: unknown, max: number) => typeof v === "string" && v ? v.slice(0, max) : undefined;
  const degree = (v: unknown) => v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Math.round(Number(v) * 10) / 10;
  const country = text(cf?.country, 2);
  return { device, browser, country: country && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : undefined, city: text(cf?.city, 80), lat: degree(cf?.latitude), lng: degree(cf?.longitude), tz: text(cf?.timezone, 40) };
}

const KNOWN: [RegExp, string, NonNullable<Source["kind"]>][] = [
  [/(^|\.)(chatgpt|openai)(\.com)?$/, "ChatGPT", "ai"], [/(^|\.)perplexity(\.ai)?$/, "Perplexity", "ai"], [/^(gemini|bard)\.google\.com$|^gemini$/, "Gemini", "ai"],
  [/(^|\.)claude(\.ai)?$/, "Claude", "ai"], [/^copilot(\.microsoft\.com)?$/, "Copilot", "ai"], [/(^|\.)deepseek(\.com)?$/, "DeepSeek", "ai"], [/^(grok|grok\.com)$/, "Grok", "ai"],
  [/(^|\.)google(\.[a-z]{2,3}){0,2}$/, "Google", "search"], [/(^|\.)bing(\.com)?$/, "Bing", "search"], [/(^|\.)duckduckgo(\.com)?$/, "DuckDuckGo", "search"], [/(^|\.)yahoo(\.[a-z]{2,3}){0,2}$/, "Yahoo", "search"], [/(^|\.)ecosia(\.org)?$/, "Ecosia", "search"], [/^search\.brave\.com$/, "Brave", "search"], [/(^|\.)yandex(\.[a-z]{2,3}){0,2}$/, "Yandex", "search"],
  [/(^|\.)(x\.com|twitter\.com|t\.co|twitter)$|^x$/, "X", "social"], [/(^|\.)(facebook\.com|fb\.com|facebook)$/, "Facebook", "social"], [/(^|\.)(instagram\.com|instagram)$/, "Instagram", "social"], [/(^|\.)(linkedin\.com|lnkd\.in|linkedin)$/, "LinkedIn", "social"], [/(^|\.)(reddit\.com|reddit)$/, "Reddit", "social"], [/(^|\.)(youtube\.com|youtu\.be|youtube)$/, "YouTube", "social"], [/(^|\.)(threads\.net|threads\.com|threads)$/, "Threads", "social"], [/(^|\.)(whatsapp\.com|wa\.me|whatsapp)$/, "WhatsApp", "social"], [/(^|\.)(t\.me|telegram)$/, "Telegram", "social"], [/(^|\.)(pinterest\.[a-z.]+|pinterest)$/, "Pinterest", "social"],
];
/** utm_source wins over the referrer. Links inside the same site are not a source. */
export function sourceOf(url: string, referrer: string | undefined, origin: string): Source {
  const params = new URL(url).searchParams; const campaign = params.get("utm_campaign")?.slice(0, 120) || undefined;
  const utm = params.get("utm_source")?.trim().toLowerCase().slice(0, 80);
  let host = utm;
  if (!host && referrer) try { const r = new URL(referrer); if (r.origin !== origin && /^https?:$/.test(r.protocol)) host = r.hostname.toLowerCase(); } catch { /* unusable referrer */ }
  if (!host) return { campaign };
  const [source, kind] = sourceName(host, !!utm); return { source, kind, campaign };
}
/** The name and kind for a host or a campaign's source. */
export function sourceName(from: string, campaign: boolean): [string, NonNullable<Source["kind"]>] {
  const host = from.trim().toLowerCase().slice(0, 80), hit = KNOWN.find(([test]) => test.test(host)); return hit ? [hit[1], hit[2]] : [host.replace(/^www\./, ""), campaign ? "campaign" : "referral"];
}

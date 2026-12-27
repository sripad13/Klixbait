// Google Search Console, read-only, through the owner's own Google sign-in.
import { sign, same } from "./auth.ts";
import { setting } from "./push.ts";
import type { SearchWords, Word } from "./types.ts";
export type GoogleEnv = { DB: D1Database; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string };
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly", API = "https://www.googleapis.com/webmasters/v3/sites", DAY = 86_400_000;
const enc = new TextEncoder(), b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)), bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// The long-lived token is stored encrypted with a key made from the dashboard password, so a copy of the database alone can't use it.
const locker = async (secret: string) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("google:" + secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function lock(secret: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await locker(secret), enc.encode(text))));
}
export async function unlock(secret: string, box: string): Promise<string | undefined> {
  const [iv, data] = box.split("."); try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv!) }, await locker(secret), bytes(data!))); } catch { return undefined; }
}

const back = (url: URL) => url.origin + "/api/google/callback";
/** The sign-in cookie doesn't come along when Google sends the owner back, so a signed, short-lived "state" stands in for it. */
export async function startGoogle(env: GoogleEnv, secret: string, url: URL, now: number): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return Response.redirect(url.origin + "/#search", 302);
  const until = String(now + 10 * 60_000), to = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [k, v] of Object.entries({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: back(url), response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state: `${until}.${await sign(secret, "google:" + until)}` })) to.searchParams.set(k, v);
  return Response.redirect(to.href, 302);
}
export async function finishGoogle(env: GoogleEnv, secret: string, url: URL, now: number): Promise<Response> {
  const [until, mac] = (url.searchParams.get("state") ?? "").split("."), code = url.searchParams.get("code"), home = (note = "") => Response.redirect(`${url.origin}/#search${note}`, 302);
  if (!until || !mac || !/^\d+$/.test(until) || Number(until) < now || !same(mac, await sign(secret, "google:" + until)) || !code) return home();
  const got = await tokens(env, { grant_type: "authorization_code", code, redirect_uri: back(url) });
  if (got?.refresh_token) await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('google', ?)").bind(await lock(secret, got.refresh_token)).run();
  return home();
}
async function tokens(env: GoogleEnv, form: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string } | undefined> {
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, ...form }) });
  if (!res.ok) { console.error("kliqbaits: Google sign-in refused", res.status); return undefined; }
  return res.json();
}

/** The property that holds a host: the address itself, or a domain property for it or a parent. */
export function propertyFor(host: string, list: string[]): string | undefined {
  const parts = host.split("."), names = parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
  return names.map(n => "sc-domain:" + n).find(p => list.includes(p)) ?? [`https://${host}/`, `https://www.${host}/`].find(p => list.includes(p));
}
type GRow = { keys?: string[]; clicks: number; impressions: number; position?: number };
const word = (rows: GRow[], name: string): Word => { const clicks = rows.reduce((a, r) => a + r.clicks, 0), shown = rows.reduce((a, r) => a + r.impressions, 0); return { name, clicks, shown, position: shown ? rows.reduce((a, r) => a + (r.position ?? 0) * r.impressions, 0) / shown : null }; };
const date = (t: number) => new Date(t).toISOString().slice(0, 10);

/** `hosts`: the main one first; pages of the others keep their address, as everywhere in the dashboard. */
export async function searchWords(env: GoogleEnv, secret: string, hosts: string[], days: number, now: number): Promise<SearchWords> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return { state: "setup" };
  const box = await setting(env.DB, "google"); if (!box) return { state: "connect" };
  // Google finishes its figures after two to three days.
  const to = now - 3 * DAY, from = to - (days - 1) * DAY;
  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default, key = `https://kliqbaits.cache/search/${encodeURIComponent(hosts.join(","))}/${date(from)}/${date(to)}`;
  const kept = await store?.match(key); if (kept) return kept.json();
  const refresh = await unlock(secret, box), access = refresh && (await tokens(env, { grant_type: "refresh_token", refresh_token: refresh }))?.access_token; if (!access) return { state: "reconnect" };
  const call = async <T,>(url: string, body?: unknown): Promise<T | undefined> => {
    const res = await fetch(url, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + access, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) { console.error("kliqbaits: Search Console said", res.status); return undefined; } return res.json();
  };
  const list = await call<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(API); if (!list) return { state: "refused" };
  const open = (list.siteEntry ?? []).filter(s => s.permissionLevel !== "siteUnverifiedUser").map(s => s.siteUrl), groups = new Map<string, string[]>();
  for (const h of hosts) { const p = propertyFor(h, open); if (p) groups.set(p, [...groups.get(p) ?? [], h]); }
  if (!groups.size) return { state: "no_site" };
  const ask = async (a: number, b: number, more: Record<string, unknown>) => (await Promise.all([...groups].map(async ([p, hs]) => (await call<{ rows?: GRow[] }>(`${API}/${encodeURIComponent(p)}/searchAnalytics/query`, { startDate: date(a), endDate: date(b), rowLimit: 1, ...more,
    // A domain property also holds addresses that aren't measured here.
    ...(p.startsWith("sc-domain:") && { dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "includingRegex", expression: `^https?://(www\\.)?(${hs.map(h => h.replace(/\./g, "\\.")).join("|")})/` }] }] }) }))))) ;
  const span = days * DAY, asked = await Promise.all([ask(from, to, {}), ask(from - span, to - span, {}), ask(from, to, { dimensions: ["query"], rowLimit: 500 }), ask(from, to, { dimensions: ["page"], rowLimit: 200 }), ask(from, to, { type: "discover" }), ask(from, to, { type: "googleNews" })]);
  if (asked[0]!.some(r => !r)) return { state: "refused" };
  const rows = (i: number) => asked[i]!.flatMap(r => r?.rows ?? []), all = (i: number) => word(rows(i), "");
  const grouped = (i: number, name: (k: string) => string) => { const m = new Map<string, GRow[]>(); for (const r of rows(i)) { const k = name(r.keys![0]!); m.set(k, [...m.get(k) ?? [], r]); } return [...m].map(([k, l]) => word(l, k)).sort((a, b) => b.clicks - a.clicks || b.shown - a.shown); };
  const page = (k: string) => { const u = new URL(k), h = u.hostname.replace(/^www\./, ""); return (h === hosts[0]!.replace(/^www\./, "") ? "" : h) + u.pathname; };
  const out: SearchWords = { state: "ready", from: date(from), to: date(to), total: all(0), before: all(1), words: grouped(2, k => k), pages: grouped(3, page), discover: all(4).clicks, news: all(5).clicks };
  await store?.put(key, new Response(JSON.stringify(out), { headers: { "cache-control": "max-age=10800" } }));
  return out;
}

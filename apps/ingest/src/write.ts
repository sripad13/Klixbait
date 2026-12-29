import type { Env, EventMessage } from "./index.ts";
import { fits } from "./index.ts";
import { isTag } from "./posts.ts";

const INSERT = `INSERT OR IGNORE INTO events
  (site_id, event_id, schema_version, event_type, event_name, session_id, client_ts, received_at,
   url, path, page_title, referrer, origin, user_agent, properties,
   source, source_kind, campaign, device, browser, country, city, lat, lng, tz, bot, back)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** One transaction. An event that is already stored is skipped, so sending twice is harmless. */
export async function writeEvents(db: D1Database, events: EventMessage[]): Promise<void> {
  const stmt = db.prepare(INSERT);
  await db.batch(events.map(e => stmt.bind(
    e.site, e.id, e.v, e.type, e.name, e.session, Math.round(e.ts), e.receivedAt,
    e.url, e.path, e.title ?? null, e.referrer ?? null, e.origin,
    e.properties ? JSON.stringify(e.properties) : null,
    e.source ?? null, e.kind ?? null, e.campaign ?? null, e.device ?? null, e.browser ?? null,
    e.country ?? null, e.city ?? null, e.lat ?? null, e.lng ?? null, e.tz ?? null, e.bot ?? null, e.back ?? null,
  )));
}

export type Leave = { v: 1; id: string; site: string; url: string; path: string; scroll: number; seconds: number; lcp?: number; taps: [number, number][]; rage?: [number, number][]; dead?: [number, number][]; next?: string; post?: string };
const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const points = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every(t => Array.isArray(t) && t.length === 2 && whole(t[0], -10_000, 10_000) && whole(t[1], 0, 10_000));
export function validLeave(value: unknown, origin: string, sites: Env["SITES"]): value is Leave {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  if (!(e.v === 1 && typeof e.id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(e.id) && typeof e.site === "string" && Object.hasOwn(sites, e.site) && fits(sites[e.site]!, origin) &&
    (e.post === undefined || isTag(e.post)) && typeof e.path === "string" && e.path.length <= 1024 && typeof e.url === "string" && e.url.length <= 2048 &&
    whole(e.scroll, 0, 100) && whole(e.seconds, 0, 3600) && (e.lcp === undefined || whole(e.lcp, 0, 600_000)) &&
    points(e.taps, 40) && (e.rage === undefined || points(e.rage, 10)) && (e.dead === undefined || points(e.dead, 10)) &&
    (e.next === undefined || (typeof e.next === "string" && e.next.length <= 2048)))) return false;
  try { const page = new URL(e.url); return page.origin === origin && page.pathname === e.path; } catch { return false; }
}
/** Links between the owner's own sites keep their path; for anyone else's site only the address is kept. */
function destination(next: string | undefined, sites: Env["SITES"]): string | null {
  if (!next) return null;
  try { const u = new URL(next); return /^https?:$/.test(u.protocol) ? u.host + (Object.values(sites).some(s => fits(s, u.origin)) ? u.pathname : "") : null; } catch { return null; }
}
/** The browser reports a view again when the reader comes back to it; the later message is the fuller one. */
export async function writeLeave(db: D1Database, e: Leave, origin: string, device: string, sites: Env["SITES"], now: number): Promise<void> {
  await db.prepare(`INSERT INTO leaves (site_id, path, view_id, at, origin, device, scroll, seconds, lcp, taps, next, rage, dead, campaign) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
    ON CONFLICT DO UPDATE SET scroll = max(scroll, excluded.scroll), seconds = max(seconds, excluded.seconds), lcp = excluded.lcp, taps = excluded.taps, next = excluded.next, rage = excluded.rage, dead = excluded.dead`)
    .bind(e.site, e.path, e.id, now, origin, device, e.scroll, e.seconds, e.lcp ?? null, e.taps.length ? JSON.stringify(e.taps) : null, destination(e.next, sites), e.rage?.length ? JSON.stringify(e.rage) : null, e.dead?.length ? JSON.stringify(e.dead) : null, e.post ?? null).run();
}

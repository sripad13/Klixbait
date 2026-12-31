import type { LiveVisitor, Report, Totals } from "./types.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR;
export const LIVE_MS = 10 * 60_000;

// ?1 is a JSON list of site ids, the main one first. Pages of the others carry their address, so "/" stays unambiguous.
export const SITES = "site_id IN (SELECT value FROM json_each(?1))";
export const PAGE = "CASE WHEN site_id = json_extract(?1, '$[0]') THEN path ELSE replace(origin, 'https://', '') || path END";

/** Visits that look automated are counted on their own (bots.ts); "quiet" ones have shown no sign of life yet and join once they do. */
export const HUMAN = "bot IS NULL";
export const READER = "CASE WHEN back IS NULL THEN NULL WHEN back < 0 THEN 'new' WHEN back = 0 THEN 'same' WHEN back = 1 THEN 'next' WHEN back <= 7 THEN 'week' WHEN back <= 30 THEN 'month' ELSE 'longer' END";

/** Links from the owner's own addresses (old subdomains, one site to the other) say nothing about who sends people, so they get a kind of their own. */
export const markOwn = <T extends { name: string; kind?: string | null }>(list: T[], root: string): T[] => list.map(s => s.kind === "referral" && (s.name === root || s.name.endsWith("." + root)) ? { ...s, kind: "own" } : s);

/** Midnight (or the full hour) that opens the period, in the viewer's time zone. */
export function periodStart(days: number, offset: number, now: number): number {
  const step = days === 1 ? HOUR : DAY, shift = offset * 60_000;
  return Math.floor((now + shift) / step) * step - shift - ((days === 1 ? 24 : days) - 1) * step;
}
/** `offset` is the viewer's UTC offset in minutes, so days start at their midnight. */
export const report = (db: D1Database, sites: string[], days: number, offset: number, now: number): Promise<Report> => { const from = periodStart(days, offset, now); return reportOver(db, sites, from, now, from - (now - from), days === 1 ? HOUR : DAY, days === 1 ? 24 : days); };
/** Straight from the visits. `before`: where the stretch to compare with starts; it is as long as this one. */
export async function reportOver(db: D1Database, sites: string[], from: number, to: number, before: number, step: number, count: number): Promise<Report> {
  // One row per visit, taken from its first event: min() makes SQLite return that row's other columns.
  const visits = `WITH v AS (SELECT session_id, min(client_ts) AS first, source, source_kind, campaign, ${PAGE} AS page, origin, country, device, browser, ${READER} AS reader FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} GROUP BY session_id) `;
  const where = `FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN}`;
  const top = (column: string) => `${visits}SELECT ${column} AS name, count(*) AS n FROM v WHERE ${column} IS NOT NULL GROUP BY 1 ORDER BY n DESC, name LIMIT 50`;
  const totals = `SELECT count(*) AS visits, coalesce(sum(p), 0) AS views, coalesce(sum(c), 0) AS events, coalesce(sum(p = 1 AND c = 0), 0) AS bounces, avg(CASE WHEN p > 1 THEN span END) / 1000.0 AS seconds FROM (SELECT sum(event_type = 'pageview') AS p, sum(event_type = 'custom') AS c, max(client_ts) - min(client_ts) AS span ${where} GROUP BY session_id)`;
  const run = (sql: string, a = from, b = to, ...more: unknown[]) => db.prepare(sql).bind(JSON.stringify(sites), a, b, ...more);
  const res = await db.batch<Record<string, unknown>>([
    run(totals), run(totals, before, Math.min(before + to - from, from - 1)),
    run(`SELECT CAST((received_at - ?2) / ?4 AS INTEGER) AS i, count(DISTINCT session_id) AS visits, sum(event_type = 'pageview') AS views ${where} GROUP BY 1`, from, to, step),
    run(`${visits}SELECT coalesce(source, 'Direct') AS name, coalesce(source_kind, 'direct') AS kind, count(*) AS n FROM v GROUP BY 1, 2 ORDER BY n DESC, name LIMIT 50`),
    run(top("campaign")),
    run(`SELECT ${PAGE} AS name, count(*) AS n, count(DISTINCT session_id) AS visits, max(page_title) AS title ${where} AND event_type = 'pageview' GROUP BY 1 ORDER BY n DESC, name LIMIT 1000`),
    run(top("page")),
    run(`SELECT event_name AS name, count(*) AS n ${where} AND event_type = 'custom' GROUP BY 1 ORDER BY n DESC, name LIMIT 50`),
    run(`WITH x AS (SELECT session_id, max(client_ts), ${PAGE} AS page ${where} AND event_type = 'pageview' GROUP BY session_id) SELECT page AS name, count(*) AS n FROM x GROUP BY 1 ORDER BY n DESC, name LIMIT 50`),
    run(top("country")), run(top("device")), run(top("browser")), run(top("replace(origin, 'https://', '')")), run(top("reader")),
  ]);
  const rows = <T,>(i: number) => res[i]!.results as T[];
  const found = new Map(rows<{ i: number; visits: number; views: number }>(2).map(r => [r.i, r]));
  return {
    from, to, step, unit: step === HOUR ? "hour" : "day", lastYear: null, totals: rows<Totals>(0)[0]!, previous: rows<Totals>(1)[0]!,
    series: Array.from({ length: count }, (_, i) => ({ t: from + i * step, visits: found.get(i)?.visits ?? 0, views: found.get(i)?.views ?? 0 })),
    sources: rows(3), campaigns: rows(4), pages: rows(5), entries: rows(6), events: rows(7), exits: rows(8), countries: rows(9), devices: rows(10), browsers: rows(11), sites: rows(12), readers: rows(13),
  };
}

/** Everyone seen in the last 10 minutes. The id is a digest, so session ids stay on the server. */
export async function live(db: D1Database, sites: string[], now: number): Promise<LiveVisitor[]> {
  const { results } = await db.prepare(`SELECT session_id, received_at AS at, ${PAGE} AS path, source, source_kind, device, country, city, lat, lng, tz FROM events
    WHERE ${SITES} AND received_at > ?2 AND ${HUMAN} AND event_type = 'pageview' ORDER BY received_at DESC, client_ts DESC LIMIT 2000`).bind(JSON.stringify(sites), now - LIVE_MS).all<Record<string, string | number | null>>();
  const out = new Map<string, LiveVisitor>();
  for (const r of results.reverse()) {
    const key = r.session_id as string; let v = out.get(key);
    if (!v) out.set(key, v = { id: "", city: null, cc: null, lat: null, lng: null, tz: null, source: "Direct", kind: "direct", device: String(r.device ?? "desktop"), trail: [] });
    if (r.source && v.kind === "direct" && !v.trail.length) { v.source = r.source as string; v.kind = r.source_kind as string; }
    v.city = r.city as string | null; v.cc = r.country as string | null; v.lat = r.lat as number | null; v.lng = r.lng as number | null; v.tz = r.tz as string | null;
    v.trail.push({ path: r.path as string, at: r.at as number });
  }
  await Promise.all([...out].map(async ([key, v]) => { const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))); v.id = [...d.slice(0, 8)].map(b => b.toString(16).padStart(2, "0")).join(""); }));
  return [...out.values()].reverse();
}

/** Hourly, because the front page promises that a city is kept for 24 hours. Reading details go after 90 days. */
export async function forgetPlaces(db: D1Database, sites: string[], now: number): Promise<void> {
  // Once a day it looks further back, in case the timer missed some hours.
  const nightly = new Date(now).getUTCHours() === 3;
  for (const site of sites) await db.prepare(`UPDATE events SET city = NULL, lat = NULL, lng = NULL, tz = NULL WHERE site_id = ?1 AND received_at < ?2 AND received_at > ?3 AND (city IS NOT NULL OR lat IS NOT NULL OR tz IS NOT NULL)`).bind(site, now - DAY + HOUR, now - (nightly ? 8 : 2) * DAY).run();
  if (nightly) for (const table of ["leaves", "alerts"]) await db.prepare(`DELETE FROM ${table} WHERE at < ?1`).bind(now - 91 * DAY).run();
}

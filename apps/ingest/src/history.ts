import { HUMAN, READER, SITES } from "./report.ts";
import type { Count, Note, Report, Totals } from "./types.ts";
const DAY = 86_400_000;
/** The calendar day a moment falls on, `offset` minutes east of UTC. */
export const dayOf = (ms: number, offset: number) => new Date(ms + offset * 60_000).toISOString().slice(0, 10);
export const dayStart = (day: string, offset: number) => Date.parse(day + "T00:00:00Z") - offset * 60_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

const WHERE = "FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at < ?3 AND " + HUMAN;
const FIRST = `WITH v AS (SELECT session_id, min(client_ts), source, source_kind, campaign, path, country, device, browser, ${READER} AS reader ${WHERE} GROUP BY session_id) `;
const TOP = "GROUP BY 2, 3 ORDER BY visits DESC, name LIMIT 300";
const visits = (dim: string, name: string, kind = "''") => `${FIRST}SELECT '${dim}' AS dim, ${name} AS name, ${kind} AS kind, count(*) AS visits, 0 AS views, 0 AS bounces, 0 AS seconds, 0 AS timed FROM v WHERE ${name} IS NOT NULL ${TOP}`;
/** One statement per list: D1 allows only a few SELECTs joined into one. */
const LISTS = [
  `SELECT 'total' AS dim, '' AS name, '' AS kind, count(*) AS visits, coalesce(sum(p), 0) AS views, coalesce(sum(p = 1 AND c = 0), 0) AS bounces, coalesce(sum(CASE WHEN p > 1 THEN span END) / 1000, 0) AS seconds, coalesce(sum(p > 1), 0) AS timed FROM (SELECT sum(event_type = 'pageview') AS p, sum(event_type = 'custom') AS c, max(client_ts) - min(client_ts) AS span ${WHERE} GROUP BY session_id)`,
  `SELECT 'page' AS dim, path AS name, '' AS kind, count(DISTINCT session_id) AS visits, count(*) AS views, 0 AS bounces, 0 AS seconds, 0 AS timed ${WHERE} AND event_type = 'pageview' GROUP BY path ORDER BY views DESC, name LIMIT 300`,
  `SELECT 'event' AS dim, event_name AS name, '' AS kind, count(DISTINCT session_id) AS visits, count(*) AS views, 0 AS bounces, 0 AS seconds, 0 AS timed ${WHERE} AND event_type = 'custom' GROUP BY event_name ORDER BY views DESC, name LIMIT 100`,
  `WITH v AS (SELECT session_id, max(client_ts), path ${WHERE} AND event_type = 'pageview' GROUP BY session_id) SELECT 'exit' AS dim, path AS name, '' AS kind, count(*) AS visits, 0 AS views, 0 AS bounces, 0 AS seconds, 0 AS timed FROM v ${TOP}`,
  visits("entry", "path"), visits("source", "coalesce(source, 'Direct')", "coalesce(source_kind, 'direct')"), visits("campaign", "campaign"), visits("country", "country"), visits("device", "device"), visits("browser", "browser"), visits("reader", "reader"),
];
type Row = { own?: number; site_id: string; dim: string; name: string; kind: string; visits: number; views: number; bounces: number; seconds: number; timed: number };

const MAX_DAYS = 5;
/** Hourly: totals up each finished day that has none yet, a few per run, so gaps and a new install catch up by themselves. */
export async function rollUp(db: D1Database, sites: string[], offset: number, now: number): Promise<number> {
  const today = dayOf(now, offset); let done = 0;
  for (const site of sites) {
    const [last, first] = await db.batch<{ day?: string; at?: number }>([
      db.prepare("SELECT max(day) AS day FROM daily WHERE site_id = ?1 AND dim = 'total'").bind(site), db.prepare("SELECT min(received_at) AS at FROM events WHERE site_id = ?1").bind(site)]);
    const from = last!.results[0]?.day ? addDays(last!.results[0].day, 1) : first!.results[0]?.at ? dayOf(first!.results[0].at, offset) : today;
    for (let day = from, n = 0; day < today && n < MAX_DAYS; day = addDays(day, 1), n++) {
      const a = dayStart(day, offset);
      // One transaction, so a day is either complete or not there.
      await db.batch(LISTS.map(sql => db.prepare(`INSERT OR REPLACE INTO daily (site_id, day, dim, name, kind, visits, views, bounces, seconds, timed) SELECT ?1, ?4, * FROM (${sql})`).bind(site, a, a + DAY, day)));
      done++;
    }
  }
  return done;
}

const totalsOf = (rows: Omit<Row, "site_id" | "dim" | "name" | "kind">[], events = 0): Totals => {
  const sum = (k: "visits" | "views" | "bounces" | "seconds" | "timed") => rows.reduce((a, r) => a + r[k], 0), timed = sum("timed");
  // Imported totals have the kind "ga".
  const own = rows.reduce((a, r) => a + ("own" in r ? r.own! : (r as Row).kind === "ga" ? 0 : r.visits), 0);
  return { ...(own < sum("visits") && { own }), visits: sum("visits"), views: sum("views"), bounces: sum("bounces"), events, seconds: timed ? sum("seconds") / timed : null };
};
const DAILY = `FROM daily WHERE ${SITES}`;
/** `part`: how much of the last day to count, because today isn't over and must be compared with as much of its counterpart. */
async function totalsBetween(db: D1Database, sites: string[], from: string, to: string, part: number): Promise<Totals> {
  const { results } = await db.prepare(`SELECT ${["own", "visits", "views", "bounces", "seconds", "timed"].map(k => `CAST(round(coalesce(sum(${k === "own" ? "CASE WHEN kind = 'ga' THEN 0 ELSE visits END" : k} * CASE WHEN day = ?3 THEN ?4 ELSE 1 END), 0)) AS INTEGER) AS ${k}`)} ${DAILY} AND dim = 'total' AND day >= ?2 AND day <= ?3`).bind(JSON.stringify(sites), from, to, part).all<Row>();
  return totalsOf(results);
}
export const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4) === "-02-29" ? "-02-28" : day.slice(4)}`;
/** How much of the day that `now` falls on has passed, 0 to 1. */
export const dayPart = (now: number, offset: number) => (now - dayStart(dayOf(now, offset), offset)) / DAY;
/** The same days one year earlier, or nothing if there was no traffic then. */
export async function lastYear(db: D1Database, sites: string[], from: number, to: number, offset: number): Promise<Totals | null> {
  const t = await totalsBetween(db, sites, yearBefore(dayOf(from, offset)), yearBefore(dayOf(to, offset)), dayPart(to, offset)); return t.visits ? t : null;
}

/** The current month and the eleven before it, from the daily totals plus today's events. `hosts` names the extra sites. */
export async function yearReport(db: D1Database, sites: string[], hosts: Record<string, string>, offset: number, now: number): Promise<Report> {
  const today = dayOf(now, offset), [y, m] = today.split("-").map(Number) as [number, number], months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7));
  const from = months[0] + "-01", ids = JSON.stringify(sites);
  const [lists, byMonth, done] = await db.batch<Row & { month: string; day: string }>([
    db.prepare(`SELECT site_id, dim, name, kind, sum(visits) AS visits, sum(views) AS views, sum(bounces) AS bounces, sum(seconds) AS seconds, sum(timed) AS timed ${DAILY} AND day >= ?2 AND day < ?3 GROUP BY 1, 2, 3, 4`).bind(ids, from, today),
    db.prepare(`SELECT substr(day, 1, 7) AS month, sum(visits) AS visits, sum(views) AS views ${DAILY} AND dim = 'total' AND day >= ?2 AND day < ?3 GROUP BY 1`).bind(ids, from, today),
    db.prepare(`SELECT site_id, max(day) AS day ${DAILY} AND dim = 'total' GROUP BY 1`).bind(ids),
  ]);
  const rows: Row[] = [...lists!.results], month = new Map(months.map(k => [k, { visits: 0, views: 0 }]));
  for (const r of byMonth!.results) month.set(r.month, { visits: r.visits, views: r.views });
  // Days without totals yet: always today, and just after midnight yesterday too.
  for (const site of sites) {
    const next = done!.results.find(r => r.site_id === site)?.day, start = dayStart(next && addDays(next, 1) < today ? addDays(next, 1) : today, offset);
    for (const { results } of await db.batch<Omit<Row, "site_id">>(LISTS.map(sql => db.prepare(sql).bind(site, start, now + 1)))) for (const r of results) {
      rows.push({ ...r, site_id: site }); if (r.dim === "total") { const t = month.get(today.slice(0, 7))!; t.visits += r.visits; t.views += r.views; }
    }
  }
  const list = (dim: string, by: "visits" | "views", limit = 50) => {
    const found = new Map<string, Count & { visits: number }>(), address = dim === "page" || dim === "entry" || dim === "exit";
    for (const r of rows) if (r.dim === dim) { const name = address && r.site_id !== sites[0] ? hosts[r.site_id] + r.name : r.name, key = r.kind + " " + name, c = found.get(key); if (c) { c.n += r[by]; c.visits += r.visits; } else found.set(key, { name, kind: r.kind || null, n: r[by], visits: r.visits }); }
    return [...found.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, limit);
  };
  const totals = rows.filter(r => r.dim === "total"), events = list("event", "views");
  return {
    from: dayStart(from, offset), to: now, step: 30 * DAY, unit: "month", lastYear: null,
    totals: totalsOf(totals, events.reduce((a, e) => a + e.n, 0)), previous: await totalsBetween(db, sites, yearBefore(from), yearBefore(today), dayPart(now, offset)),
    series: months.map(k => ({ t: Date.parse(k + "-15T00:00:00Z"), ...month.get(k)! })),
    sources: list("source", "visits"), campaigns: list("campaign", "visits"), pages: list("page", "views", 1000), entries: list("entry", "visits"), exits: list("exit", "visits"), events,
    countries: list("country", "visits"), devices: list("device", "visits"), browsers: list("browser", "visits"), readers: list("reader", "visits"),
    sites: sites.map(s => ({ name: hosts[s]!, n: totals.filter(r => r.site_id === s).reduce((a, r) => a + r.visits, 0) })).filter(s => s.n).sort((a, b) => b.n - a.n),
  };
}

export const notes = async (db: D1Database, site: string): Promise<Note[]> => (await db.prepare("SELECT id, day, text FROM notes WHERE site_id = ? ORDER BY day DESC, id LIMIT 300").bind(site).all()).results as unknown as Note[];
export async function addNote(db: D1Database, site: string, body: unknown): Promise<Note | { error: string }> {
  const b = (body ?? {}) as Record<string, unknown>, text = typeof b.text === "string" ? b.text.trim() : "", day = b.day;
  if (!text || text.length > 140 || typeof day !== "string" || !/^20\d\d-\d\d-\d\d$/.test(day) || addDays(day, 0) !== day) return { error: "bad_note" };
  const note = { id: crypto.randomUUID().slice(0, 13), day, text };
  const done = await db.prepare("INSERT INTO notes (site_id, id, day, text) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT count(*) FROM notes WHERE site_id = ?1) < 300").bind(site, note.id, day, text).run();
  return done.meta.changes ? note : { error: "too_many_notes" };
}

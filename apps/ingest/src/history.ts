import { BOT_LISTS } from "./bots.ts";
import { addDays, dayOf, dayPart, dayStart, yearBefore } from "./day.ts";
import { byMonth, readPeriod, type Period } from "./period.ts";
import { storeDay, titles } from "./reading.ts";
import { HUMAN, READER, SITES } from "./report.ts";
import { storeStories } from "./stories.ts";
import type { Count, Note, Report, Totals } from "./types.ts";
const DAY = 86_400_000;

const WHERE = "FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at < ?3 AND " + HUMAN;
/** Someone who reads on past midnight started their visit the day before, and is counted there. */
const EARLIER = `(SELECT session_id FROM events WHERE site_id = ?1 AND received_at >= ?2 - 3600000 AND received_at < ?2)`;
const FIRST = `WITH v AS MATERIALIZED (SELECT session_id, min(client_ts), source, source_kind, campaign, path, country, device, browser, ${READER} AS reader ${WHERE} GROUP BY session_id HAVING session_id NOT IN ${EARLIER}) `;
const NONE = "0 AS bounces, 0 AS seconds, 0 AS timed", TOP = "GROUP BY 2, 3 ORDER BY visits DESC, name LIMIT 300";
const visits = (dim: string, name: string, kind = "''") => `SELECT * FROM (SELECT '${dim}' AS dim, ${name} AS name, ${kind} AS kind, count(*) AS visits, 0 AS views, ${NONE} FROM v WHERE ${name} IS NOT NULL ${TOP})`;
/** What the reports of a longer period need. D1 joins at most five SELECTs into one. */
const LISTS = [
  `SELECT 'total' AS dim, '' AS name, '' AS kind, coalesce(sum(began), 0) AS visits, coalesce(sum(p), 0) AS views, coalesce(sum(began AND p = 1 AND c = 0), 0) AS bounces, coalesce(sum(CASE WHEN p > 1 THEN span END) / 1000, 0) AS seconds, coalesce(sum(p > 1), 0) AS timed FROM (SELECT session_id NOT IN ${EARLIER} AS began, sum(event_type = 'pageview') AS p, sum(event_type = 'custom') AS c, max(client_ts) - min(client_ts) AS span ${WHERE} GROUP BY session_id)`,
  `SELECT 'page' AS dim, path AS name, '' AS kind, count(DISTINCT session_id) AS visits, count(*) AS views, ${NONE} ${WHERE} AND event_type = 'pageview' GROUP BY path ORDER BY views DESC, name LIMIT 300`,
  `SELECT 'event' AS dim, event_name AS name, '' AS kind, count(DISTINCT session_id) AS visits, count(*) AS views, ${NONE} ${WHERE} AND event_type = 'custom' GROUP BY event_name ORDER BY views DESC, name LIMIT 100`,
  `WITH v AS (SELECT session_id, max(client_ts), path ${WHERE} AND event_type = 'pageview' GROUP BY session_id) SELECT 'exit' AS dim, path AS name, '' AS kind, count(*) AS visits, 0 AS views, ${NONE} FROM v ${TOP}`,
  FIRST + [visits("entry", "path"), visits("source", "coalesce(source, 'Direct')", "coalesce(source_kind, 'direct')"), visits("campaign", "campaign"), visits("country", "country")].join(" UNION ALL "),
  FIRST + [visits("device", "device"), visits("browser", "browser"), visits("reader", "reader")].join(" UNION ALL "),
];
/** Views per hour of the day, for the hourly check. Only stored. */
const HOURS = `SELECT 'hour' AS dim, CAST((received_at - ?2) / 3600000 AS INTEGER) AS name, '' AS kind, 0 AS visits, count(*) AS views, ${NONE} ${WHERE} AND event_type = 'pageview' GROUP BY 2`;
const DIMS = "dim IN ('total', 'page', 'event', 'exit', 'entry', 'source', 'campaign', 'country', 'device', 'browser', 'reader')";
type Row = { own?: number; site_id: string; day: string; dim: string; name: string; kind: string; visits: number; views: number; bounces: number; seconds: number; timed: number };

const MAX_DAYS = 5;
/** Hourly: sums up each finished day that isn't yet, a few per run, so gaps and a new install catch up by themselves. */
export async function rollUp(db: D1Database, sites: string[], offset: number, now: number): Promise<number> {
  const today = dayOf(now, offset); let done = 0;
  for (const site of sites) for (let day = await nextDay(db, site, offset, today), n = 0; day < today && n < MAX_DAYS; day = addDays(day, 1), n++) {
    const a = dayStart(day, offset);
    // Stories first: if that fails, the day is tried again. The rest is one transaction, so a day is either complete or not there.
    await storeStories(db, site, addDays(day, -1), offset);
    await db.batch([...[...LISTS, ...BOT_LISTS, HOURS].map(sql => db.prepare(`INSERT OR REPLACE INTO daily (site_id, day, dim, name, kind, visits, views, bounces, seconds, timed) SELECT ?1, ?4, * FROM (${sql})`).bind(site, a, a + DAY, day)), ...storeDay(db, site, day, offset),
      db.prepare("INSERT OR REPLACE INTO daily (site_id, day, dim, name, kind, visits, views, bounces, seconds, timed) VALUES (?, ?, 'done', '', '', 0, 0, 0, 0, 0)").bind(site, day)]);
    done++;
  }
  return done;
}
/** The first day of a site that isn't summed up yet. */
async function nextDay(db: D1Database, site: string, offset: number, today: string): Promise<string> {
  const [last, first] = await db.batch<{ day?: string; at?: number }>([db.prepare("SELECT max(day) AS day FROM daily WHERE site_id = ?1 AND dim = 'done'").bind(site), db.prepare("SELECT min(received_at) AS at FROM events WHERE site_id = ?1").bind(site)]);
  return last!.results[0]?.day ? addDays(last!.results[0].day, 1) : first!.results[0]?.at ? dayOf(first!.results[0].at, offset) : today;
}

const totalsOf = (rows: Omit<Row, "site_id" | "day" | "dim" | "name" | "kind">[], events = 0): Totals => {
  const sum = (k: "visits" | "views" | "bounces" | "seconds" | "timed") => rows.reduce((a, r) => a + r[k], 0), timed = sum("timed");
  // Imported totals have the kind "ga".
  const own = rows.reduce((a, r) => a + ("own" in r ? r.own! : (r as Row).kind === "ga" ? 0 : r.visits), 0);
  return { ...(own < sum("visits") && { own }), visits: sum("visits"), views: sum("views"), bounces: sum("bounces"), events, seconds: timed ? sum("seconds") / timed : null };
};
const DAILY = `FROM daily WHERE ${SITES}`;
/** `first` and `last`: how much of those days to count, because today isn't over and must be compared with as much time. */
export async function totalsBetween(db: D1Database, sites: string[], from: string, to: string, first: number, last: number): Promise<Totals> {
  const { results } = await db.prepare(`SELECT ${["own", "visits", "views", "bounces", "seconds", "timed"].map(k => `CAST(round(coalesce(sum(${k === "own" ? "CASE WHEN kind = 'ga' THEN 0 ELSE visits END" : k} * CASE day WHEN ?2 THEN ?4 WHEN ?3 THEN ?5 ELSE 1 END), 0)) AS INTEGER) AS ${k}`)} ${DAILY} AND dim = 'total' AND day >= ?2 AND day <= ?3`).bind(JSON.stringify(sites), from, to, first, last).all<Row>();
  return totalsOf(results);
}
/** The same days one year earlier, or nothing if there was no traffic then. */
export async function lastYear(db: D1Database, sites: string[], from: number, to: number, offset: number): Promise<Totals | null> {
  const t = await totalsBetween(db, sites, yearBefore(dayOf(from, offset)), yearBefore(dayOf(to, offset)), 1, dayPart(to, offset)); return t.visits ? t : null;
}

/**
 * A report over whole days, from the stored days plus what is newer. `span` 365 means the current month and the eleven before it.
 * Days are the owner's (`offset`); `viewer` only places them on the chart. `hosts` names the extra sites.
 */
export async function daysReport(db: D1Database, sites: string[], hosts: Record<string, string>, span: number | Pick<Period, "first" | "last" | "days" | "year">, offset: number, now: number, viewer = offset): Promise<Report> {
  const today = dayOf(now, offset), { first: from, last, days, year } = typeof span === "number" ? readPeriod(String(span), offset, offset, now, true)! : span, ids = JSON.stringify(sites), months = byMonth({ days }), over = last < today, end = over ? addDays(last, 1) : today;
  const keys: string[] = []; for (let d = from; d <= last; d = addDays(d, 1)) { const k = months ? d.slice(0, 7) : d; if (keys.at(-1) !== k) keys.push(k); }
  const [lists, points] = await db.batch<Row>([
    db.prepare(`SELECT site_id, dim, name, kind, sum(visits) AS visits, sum(views) AS views, sum(bounces) AS bounces, sum(seconds) AS seconds, sum(timed) AS timed ${DAILY} AND ${DIMS} AND day >= ?2 AND day < ?3 GROUP BY 1, 2, 3, 4`).bind(ids, from, end),
    db.prepare(`SELECT substr(day, 1, ?4) AS day, sum(visits) AS visits, sum(views) AS views ${DAILY} AND dim = 'total' AND day >= ?2 AND day < ?3 GROUP BY 1`).bind(ids, from, end, months ? 7 : 10),
  ]);
  const rows: Omit<Row, "day">[] = [...lists!.results], point = new Map(keys.map(k => [k, { visits: 0, views: 0 }]));
  for (const r of points!.results) point.set(r.day, { visits: r.visits, views: r.views });
  // Days that aren't summed up yet: always today, and just after midnight yesterday too.
  for (const site of sites) for (let day = [await nextDay(db, site, offset, today), from, addDays(today, -MAX_DAYS)].sort().at(-1)!; day <= last; day = addDays(day, 1)) {
    const a = dayStart(day, offset);
    for (const { results } of await db.batch<Row>(LISTS.map(sql => db.prepare(sql).bind(site, a, Math.min(a + DAY, now + 1))))) for (const r of results) {
      rows.push({ ...r, site_id: site }); if (r.dim === "total") { const t = point.get(months ? day.slice(0, 7) : day)!; t.visits += r.visits; t.views += r.views; }
    }
  }
  const list = (dim: string, by: "visits" | "views", limit = 50) => {
    const found = new Map<string, Count & { visits: number }>(), address = dim === "page" || dim === "entry" || dim === "exit";
    for (const r of rows) if (r.dim === dim) { const name = address && r.site_id !== sites[0] ? hosts[r.site_id] + r.name : r.name, key = r.kind + " " + name, c = found.get(key); if (c) { c.n += r[by]; c.visits += r.visits; } else found.set(key, { name, kind: r.kind || null, n: r[by], visits: r.visits }); }
    return [...found.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, limit);
  };
  const totals = rows.filter(r => r.dim === "total"), events = list("event", "views"), part = over ? 1 : dayPart(now, offset), start = dayStart(from, offset), to = over ? dayStart(end, offset) - 1 : now, called = months ? undefined : await titles(db, sites, hosts, start, to, offset);
  return {
    from: start, to, over, step: months ? 30 * DAY : DAY, unit: months ? "month" : "day", lastYear: null, totals: totalsOf(totals, events.reduce((a, e) => a + e.n, 0)),
    previous: year ? await totalsBetween(db, sites, yearBefore(from), yearBefore(last), 1, part) : await totalsBetween(db, sites, addDays(from, -days), addDays(from, -1), part, 1),
    series: keys.map(k => ({ t: months ? Date.parse(k + "-15T00:00:00Z") : dayStart(k, viewer), ...point.get(k)! })),
    sources: list("source", "visits"), campaigns: list("campaign", "visits"), pages: list("page", "views", 1000).map(p => called?.has(p.name) ? { ...p, title: called.get(p.name)! } : p), entries: list("entry", "visits"), exits: list("exit", "visits"), events,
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

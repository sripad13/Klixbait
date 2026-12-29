// Pages, one row per day: how they were read, played and written. Finished days are stored once (history.ts); only what is newer is worked out again.
import { dayOf, dayStart, addDays } from "./day.ts";
import { HUMAN } from "./report.ts";
import type { Games, Group, Insights } from "./types.ts";
type Sums = { sessions: number; visits: number; views: number; starts: number; ends: number; shares: number; players: number; repeaters: number; replays: number; reads: number; scroll: number; most: number; seconds: number; timed: number; rage: number; dead: number; missing: number };
type Page = Sums & { site_id: string; day: string; path: string; origin: string | null; title: string | null; author: string | null; section: string | null; published: string | null; missing_at: number | null; missing_from: string | null; lcp: number | null; age: number | null };
const SUMS = ["sessions", "visits", "views", "starts", "ends", "shares", "players", "repeaters", "replays", "reads", "scroll", "most", "seconds", "timed", "rage", "dead", "missing"] as const;
const COLUMNS = ["path", "origin", "title", "author", "section", "published", "missing_at", "missing_from", "lcp", ...SUMS] as const;

const on = (at: string) => `date((${at} + ?4) / 1000, 'unixepoch')`, LEFT = `FROM leaves WHERE site_id = ?1 AND at >= ?2 AND at < ?3`, text = (key: string) => `max(json_extract(properties, '$.${key}'))`, lost = "json_extract(properties, '$.missing') = 1", quarter = "max(CASE WHEN i = (timed * 3 + 3) / 4 THEN lcp END)";
/** ?1 site, ?2 from, ?3 until, ?4 the owner's distance from UTC in ms, ?5 how many. */
const PAGES = `WITH e AS MATERIALIZED (SELECT ${on("received_at")} AS day, path, origin, session_id, event_type, event_name, page_title, properties, referrer, received_at FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at < ?3 AND ${HUMAN}),
  s AS (SELECT day, path, session_id, sum(event_type = 'pageview') AS v, sum(event_name = 'game_start') AS st, sum(event_name = 'game_end') AS en, sum(event_name = 'game_share') AS sh FROM e GROUP BY 1, 2, 3),
  g AS (SELECT day, path, count(*) AS sessions, sum(v > 0) AS visits, sum(v) AS views, sum(st) AS starts, sum(en) AS ends, sum(sh) AS shares, sum(st > 0) AS players, sum(st > 1) AS repeaters, sum(max(st - 1, 0)) AS replays FROM s GROUP BY 1, 2),
  p AS (SELECT day, path, max(origin) AS origin, max(page_title) AS title, ${text("author")} AS author, ${text("section")} AS section, ${text("published")} AS published, sum(coalesce(${lost}, 0)) AS missing, max(CASE WHEN ${lost} THEN received_at END) AS missing_at, max(CASE WHEN ${lost} THEN replace(referrer, 'https://', '') END) AS missing_from FROM e GROUP BY 1, 2),
  r AS MATERIALIZED (SELECT ${on("at")} AS day, path, origin, scroll, seconds, lcp, rage, dead ${LEFT}),
  o AS (SELECT *, row_number() OVER (PARTITION BY day, path ORDER BY lcp IS NULL, lcp) AS i, count(lcp) OVER (PARTITION BY day, path) AS timed FROM r),
  l AS (SELECT day, path, max(origin) AS origin, count(*) AS reads, sum(scroll) AS scroll, sum(scroll >= 75) AS most, sum(seconds) AS seconds, max(timed) AS timed, ${quarter} AS lcp, coalesce(sum(json_array_length(rage)), 0) AS rage, coalesce(sum(json_array_length(dead)), 0) AS dead FROM o GROUP BY 1, 2),
  k AS (SELECT day, path FROM g UNION SELECT day, path FROM l)
  SELECT k.day, k.path, coalesce(p.origin, l.origin) AS origin, title, author, section, published, missing_at, missing_from, lcp, ${SUMS.map(c => `coalesce(${c}, 0) AS ${c}`).join(", ")}
  FROM k LEFT JOIN g USING (day, path) LEFT JOIN p USING (day, path) LEFT JOIN l USING (day, path) ORDER BY views DESC, reads DESC, k.path LIMIT ?5`;
const SPEED = `WITH o AS (SELECT ${on("at")} AS day, lcp ${LEFT} AND lcp IS NOT NULL), x AS (SELECT day, lcp, row_number() OVER (PARTITION BY day ORDER BY lcp) AS i, count(*) OVER (PARTITION BY day) AS timed FROM o)
  SELECT day, '' AS path, max(timed) AS timed, ${quarter} AS lcp FROM x GROUP BY 1`;

/** Statements that store one finished day. */
export function storeDay(db: D1Database, site: string, day: string, offset: number): D1PreparedStatement[] {
  const a = dayStart(day, offset), b = dayStart(addDays(day, 1), offset), names = COLUMNS.join(", ");
  return [db.prepare(`INSERT OR REPLACE INTO reading (site_id, day, ${names}) SELECT ?1, day, ${names} FROM (${PAGES})`).bind(site, a, b, offset * 60_000, 1000),
    db.prepare(`INSERT OR REPLACE INTO reading (site_id, day, path, timed, lcp, ${SUMS.filter(c => c !== "timed").join(", ")}) SELECT ?1, day, path, timed, lcp, ${SUMS.filter(c => c !== "timed").map(() => "0").join(", ")} FROM (${SPEED})`).bind(site, a, b, offset * 60_000)];
}
/** From when on a site has to be read visit by visit: the first day that isn't stored, or all of it when the period doesn't start at midnight. */
export async function liveFrom(db: D1Database, sites: string[], from: number, offset: number): Promise<Map<string, number>> {
  if (from !== dayStart(dayOf(from, offset), offset)) return new Map(sites.map(s => [s, from]));
  const { results } = await db.prepare("SELECT value AS site, (SELECT max(day) FROM daily WHERE site_id = value AND dim = 'done') AS day FROM json_each(?1)").bind(JSON.stringify(sites)).all<{ site: string; day: string | null }>();
  return new Map(results.map(r => [r.site, r.day ? Math.max(from, dayStart(addDays(r.day, 1), offset)) : from]));
}

const AGES: [string, number][] = [["First day", 1], ["First week", 7], ["First month", 30], ["First year", 365], ["Older", Infinity]];
/** Age when read, not today: a story read on its first day stays "first day". */
const ageOf = (day: string, born: string | null) => { const d = born ? (Date.parse(day) - Date.parse(born)) / 86_400_000 : NaN; return Number.isNaN(d) ? null : AGES.findIndex(([, below]) => d < below); };
async function pages(db: D1Database, sites: string[], from: number, to: number, offset: number): Promise<{ rows: Page[]; speed: { lcp: number | null; timed: number | null } }> {
  const live = await liveFrom(db, sites, from, offset), stored = [...live.values()].some(at => at > from), rows: Page[] = [];
  if (stored) {
    const gap = "julianday(day) - julianday(published)";
    rows.push(...(await db.prepare(`SELECT site_id, path, CASE WHEN published IS NULL THEN NULL ${AGES.map(([, d], i) => d === Infinity ? `ELSE ${i}` : `WHEN ${gap} < ${d} THEN ${i}`).join(" ")} END AS age, max(origin) AS origin, max(title) AS title, max(author) AS author, max(section) AS section, max(missing_at) AS missing_at, max(missing_from) AS missing_from,
      1.0 * sum(lcp * timed) / nullif(sum(CASE WHEN lcp IS NOT NULL THEN timed END), 0) AS lcp, ${SUMS.map(c => `sum(${c}) AS ${c}`).join(", ")} FROM reading WHERE site_id IN (SELECT value FROM json_each(?1)) AND day >= ?2 AND day <= ?3 GROUP BY 1, 2, 3 ORDER BY sum(views) DESC, path LIMIT 2500`).bind(JSON.stringify(sites), dayOf(from, offset), dayOf(to, offset)).all<Page>()).results);
  }
  for (const [site, at] of live) if (at <= to) {
    const [now, fast] = await db.batch<Page>([db.prepare(PAGES).bind(site, at, to + 1, offset * 60_000, 2500), db.prepare(SPEED).bind(site, at, to + 1, offset * 60_000)]);
    for (const r of [...now!.results, ...fast!.results]) rows.push({ ...r, site_id: site, age: ageOf(r.day, r.published) });
  }
  const all = rows.filter(r => r.path === "" && r.lcp !== null), timed = all.reduce((a, r) => a + r.timed, 0);
  return { rows: rows.filter(r => r.path !== ""), speed: { lcp: timed ? Math.round(all.reduce((a, r) => a + r.lcp! * r.timed, 0) / timed) : null, timed: timed || null } };
}
const zero = () => Object.fromEntries(SUMS.map(k => [k, 0])) as Sums;
const plus = (a: Sums, b: Sums) => { for (const k of SUMS) a[k] += b[k]; };
type Whole = Sums & { name: string; title: string | null; author: string | null; section: string | null; missing_at: number; missing_from: string | null; fast: number; measured: number };
/** One entry per page. Pages of the extra sites carry their address, as everywhere. */
function byPage(rows: Page[], main: string): Whole[] {
  const out = new Map<string, Whole>();
  for (const r of rows) {
    const name = (r.site_id === main ? "" : (r.origin ?? "").replace("https://", "")) + r.path; let p = out.get(name);
    if (!p) out.set(name, p = { ...zero(), name, title: null, author: null, section: null, missing_at: 0, missing_from: null, fast: 0, measured: 0 });
    plus(p, r); for (const k of ["title", "author", "section", "missing_from"] as const) if ((r[k] ?? "") > (p[k] ?? "")) p[k] = r[k]; p.missing_at = Math.max(p.missing_at, r.missing_at ?? 0); if (r.lcp !== null) { p.fast += r.lcp * r.timed; p.measured += r.timed; }
  }
  return [...out.values()];
}
const reading = (s: Sums) => ({ scroll: s.reads ? s.scroll / s.reads : null, most: s.reads ? s.most / s.reads : null, seconds: s.reads ? s.seconds / s.reads : null });
const most = <T extends { name: string }>(list: T[], n: (x: T) => number, limit: number) => list.sort((a, b) => n(b) - n(a) || (a.name < b.name ? -1 : 1)).slice(0, limit);

/** How pages are read: depth, time and speed per page, the same per author and section, and links that lead nowhere. */
export async function insights(db: D1Database, sites: string[], from: number, to: number, offset = 0): Promise<Insights> {
  const { rows, speed } = await pages(db, sites, from, to, offset), all = byPage(rows, sites[0]!);
  const group = (key: "author" | "section") => { const m = new Map<string, Sums & { name: string; pages: number }>(); for (const p of all) if (p[key] && p.views) { const g = m.get(p[key]) ?? { ...zero(), name: p[key], pages: 0 }; m.set(p[key], g); plus(g, p); g.pages++; } return most([...m.values()].map((g): Group => ({ name: g.name, pages: g.pages, n: g.views, visits: g.visits, ...reading(g) })), g => g.n, 50); };
  const ages = AGES.map(([name], i): Group => { const s = zero(), seen = new Set<string>(); for (const r of rows) if (r.age === i) { plus(s, r); if (r.views) seen.add(r.site_id + r.path); } return { name, pages: seen.size, n: s.views, visits: s.visits, ...reading(s) }; });
  return {
    pages: most(all.filter(p => p.reads).map(p => ({ name: p.name, n: p.reads, ...reading(p), timed: p.timed, lcp: p.measured ? Math.round(p.fast / p.measured) : null })), p => p.n, 1000), speed, authors: group("author"), sections: group("section"), ages: ages.filter(a => a.n),
    stuck: most(all.filter(p => p.rage + p.dead).map(p => ({ name: p.name, rage: p.rage, dead: p.dead, views: p.reads })), p => p.rage + p.dead, 100), missing: most(all.filter(p => p.missing).map(p => ({ name: p.name, n: p.missing, at: p.missing_at, source: p.missing_from })), p => p.n, 100),
  };
}
/** A game is the page its events come from. A replay is a second start of the same game in one visit. */
export async function games(db: D1Database, sites: string[], from: number, to: number, offset = 0): Promise<Games> {
  return most(byPage((await pages(db, sites, from, to, offset)).rows, sites[0]!).filter(p => p.starts + p.ends + p.shares).map(p => ({ name: p.name, visits: p.sessions, players: p.players, starts: p.starts, ends: p.ends, shares: p.shares, replays: p.replays, repeaters: p.repeaters })), g => g.starts, 100);
}
/** Views, visits and title of one page. */
export async function onePageTotals(db: D1Database, site: string, path: string, from: number, to: number, offset: number): Promise<{ views: number; visits: number; title: string | null }> {
  const at = (await liveFrom(db, [site], from, offset)).get(site)!, empty = { views: 0, visits: 0, title: null };
  const [old, now] = await db.batch<{ views: number; visits: number; title: string | null }>([
    db.prepare("SELECT coalesce(sum(views), 0) AS views, coalesce(sum(visits), 0) AS visits, max(title) AS title FROM reading WHERE site_id = ?1 AND day >= ?2 AND day <= ?4 AND path = ?3").bind(site, at > from ? dayOf(from, offset) : "9999", path, dayOf(to, offset)),
    db.prepare(`SELECT count(*) AS views, count(DISTINCT session_id) AS visits, max(page_title) AS title FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at <= ?3 AND path = ?4 AND ${HUMAN} AND event_type = 'pageview'`).bind(site, at, to, path)]);
  const a = old!.results[0] ?? empty, b = now!.results[0] ?? empty; return { views: a.views + b.views, visits: a.visits + b.visits, title: b.title ?? a.title };
}
/** What pages call themselves, for the lists of a longer period. */
export async function titles(db: D1Database, sites: string[], hosts: Record<string, string>, from: number, to: number, offset: number): Promise<Map<string, string>> {
  const live = await liveFrom(db, sites, from, offset), out = new Map<string, string>();
  const add = (rows: { site_id: string; path: string; title: string | null }[]) => { for (const r of rows) if (r.title) out.set((r.site_id === sites[0] ? "" : hosts[r.site_id]!) + r.path, r.title); };
  add((await db.prepare("SELECT site_id, path, max(title) AS title FROM reading WHERE site_id IN (SELECT value FROM json_each(?1)) AND day >= ?2 AND day <= ?3 AND title IS NOT NULL GROUP BY 1, 2 ORDER BY sum(views) DESC LIMIT 1000").bind(JSON.stringify(sites), dayOf(from, offset), dayOf(to, offset)).all<{ site_id: string; path: string; title: string }>()).results);
  for (const [site, at] of live) if (at <= to) add((await db.prepare("SELECT ?1 AS site_id, path, max(page_title) AS title FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at <= ?3 AND event_type = 'pageview' GROUP BY path LIMIT 1000").bind(site, at, to).all<{ site_id: string; path: string; title: string | null }>()).results);
  return out;
}

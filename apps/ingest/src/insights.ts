import type { Env, Site } from "./index.ts";
import { originOf, rootOf } from "./index.ts";
import { HUMAN, markOwn, PAGE, report, SITES } from "./report.ts";
import type { Alert, Games, Goal, GoalResult, Insights, PageDetail, Report, Shared } from "./types.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR;
const VIEWS = `FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN}`;
const LEFT = `FROM leaves WHERE ${SITES} AND at >= ?2 AND at <= ?3`;
type Row = Record<string, unknown>;
const runner = (db: D1Database, sites: string[], from: number, to: number) => (sql: string, ...more: unknown[]) => db.prepare(sql).bind(JSON.stringify(sites), from, to, ...more);

/** How pages are read: depth, time and speed per page, the same per author and section, and links that lead nowhere. */
export async function insights(db: D1Database, sites: string[], from: number, to: number, offset = 0): Promise<Insights> {
  const run = runner(db, sites, from, to);
  const group = (key: string) => `WITH p AS (SELECT site_id, path, max(json_extract(properties, '$.${key}')) AS name, count(*) AS n, count(DISTINCT session_id) AS visits ${VIEWS} AND event_type = 'pageview' GROUP BY 1, 2 HAVING name IS NOT NULL),
    l AS (SELECT site_id, path, count(*) AS c, sum(scroll) AS scroll, sum(scroll >= 75) AS most, sum(seconds) AS seconds ${LEFT} GROUP BY 1, 2)
    SELECT p.name, count(*) AS pages, sum(n) AS n, sum(p.visits) AS visits, 1.0 * sum(l.scroll) / sum(c) AS scroll, 1.0 * sum(most) / sum(c) AS most, 1.0 * sum(l.seconds) / sum(c) AS seconds FROM p LEFT JOIN l USING (site_id, path) GROUP BY p.name ORDER BY n DESC LIMIT 50`;
  const res = await db.batch<Row>([
    run(`WITH l AS (SELECT ${PAGE} AS name, scroll, seconds, lcp, row_number() OVER (PARTITION BY site_id, path ORDER BY lcp IS NULL, lcp) AS i, count(lcp) OVER (PARTITION BY site_id, path) AS timed ${LEFT})
      SELECT name, count(*) AS n, avg(scroll) AS scroll, avg(scroll >= 75) AS most, avg(seconds) AS seconds, max(timed) AS timed, max(CASE WHEN i = (timed * 3 + 3) / 4 THEN lcp END) AS lcp FROM l GROUP BY name ORDER BY n DESC LIMIT 1000`),
    run(`WITH l AS (SELECT lcp, row_number() OVER (ORDER BY lcp) AS i, count(*) OVER () AS timed ${LEFT} AND lcp IS NOT NULL) SELECT max(timed) AS timed, max(CASE WHEN i = (timed * 3 + 3) / 4 THEN lcp END) AS lcp FROM l`),
    run(group("author")), run(group("section")),
    // Age when read, not today: a story read on its first day stays "first day". ?4 turns the time of reading into the owner's date.
    run(`WITH a AS (SELECT site_id, path, max(json_extract(properties, '$.published')) AS born ${VIEWS} AND event_type = 'pageview' GROUP BY 1, 2 HAVING born IS NOT NULL),
      p AS (SELECT e.site_id, e.path, e.session_id, julianday(date((e.received_at + ?4) / 1000, 'unixepoch')) - julianday(born) AS age FROM (SELECT site_id, path, session_id, received_at ${VIEWS} AND event_type = 'pageview') e JOIN a USING (site_id, path)),
      l AS (SELECT l.scroll, l.seconds, julianday(date((l.at + ?4) / 1000, 'unixepoch')) - julianday(born) AS age FROM (SELECT site_id, path, scroll, seconds, at ${LEFT}) l JOIN a USING (site_id, path)),
      g(i, name, low, high) AS (VALUES (0, 'First day', -9, 1), (1, 'First week', 1, 7), (2, 'First month', 7, 30), (3, 'First year', 30, 365), (4, 'Older', 365, 99999))
      SELECT name, (SELECT count(*) FROM (SELECT DISTINCT site_id, path FROM p WHERE age >= low AND age < high)) AS pages, (SELECT count(*) FROM p WHERE age >= low AND age < high) AS n, (SELECT count(DISTINCT session_id) FROM p WHERE age >= low AND age < high) AS visits,
      (SELECT avg(scroll) FROM l WHERE age >= low AND age < high) AS scroll, (SELECT avg(scroll >= 75) FROM l WHERE age >= low AND age < high) AS most, (SELECT avg(seconds) FROM l WHERE age >= low AND age < high) AS seconds FROM g ORDER BY i`, offset * 60_000),
    run(`SELECT * FROM (SELECT ${PAGE} AS name, coalesce(sum(json_array_length(rage)), 0) AS rage, coalesce(sum(json_array_length(dead)), 0) AS dead, count(*) AS views ${LEFT} GROUP BY 1) WHERE rage + dead > 0 ORDER BY rage + dead DESC, name LIMIT 100`),
    run(`SELECT ${PAGE} AS name, count(*) AS n, max(received_at) AS at, max(replace(referrer, 'https://', '')) AS source ${VIEWS} AND event_type = 'pageview' AND json_extract(properties, '$.missing') = 1 GROUP BY 1 ORDER BY n DESC, name LIMIT 100`),
  ]);
  return { pages: res[0]!.results, speed: res[1]!.results[0]!, authors: res[2]!.results, sections: res[3]!.results, ages: res[4]!.results.filter(a => a.n), stuck: res[5]!.results, missing: res[6]!.results } as unknown as Insights;
}

/** A game is the page its events come from. A replay is a second start of the same game in one visit. */
export async function games(db: D1Database, sites: string[], from: number, to: number): Promise<Games> {
  const { results } = await runner(db, sites, from, to)(`WITH g AS (SELECT site_id, path, session_id, origin, sum(event_name = 'game_start') AS starts, sum(event_name = 'game_end') AS ends, sum(event_name = 'game_share') AS shares, sum(event_type = 'pageview') AS views ${VIEWS} GROUP BY 1, 2, 3)
    SELECT ${PAGE} AS name, count(*) AS visits, sum(starts > 0) AS players, sum(starts) AS starts, sum(ends) AS ends, sum(shares) AS shares, sum(max(starts - 1, 0)) AS replays, sum(starts > 1) AS repeaters FROM g GROUP BY 1 HAVING sum(starts) + sum(ends) + sum(shares) > 0 ORDER BY starts DESC, name LIMIT 100`).all();
  return results as unknown as Games;
}

const goalMatch = "((g.kind = 'event' AND e.event_type = 'custom' AND e.event_name = g.target) OR (g.kind = 'page' AND e.event_type = 'pageview' AND CASE WHEN substr(g.target, -1) = '*' THEN substr(e.page, 1, length(g.target) - 1) = substr(g.target, 1, length(g.target) - 1) ELSE e.page = g.target END))";
/** Visits that reached each goal, and the source each of those visits came from. */
export async function goals(db: D1Database, sites: string[], from: number, to: number): Promise<GoalResult[]> {
  const run = runner(db, sites, from, to);
  const base = `WITH e AS (SELECT session_id, event_type, event_name, ${PAGE} AS page ${VIEWS}), v AS (SELECT session_id, min(client_ts), coalesce(source, 'Direct') AS source, coalesce(source_kind, 'direct') AS source_kind ${VIEWS} GROUP BY session_id) `;
  const [list, hits, all] = await db.batch<Row>([
    db.prepare("SELECT id, name, kind, target FROM goals WHERE site_id = ?1 ORDER BY name").bind(sites[0]),
    run(`${base}SELECT g.id, v.source AS name, v.source_kind AS kind, count(DISTINCT v.session_id) AS n FROM goals g JOIN e ON ${goalMatch} JOIN v USING (session_id) WHERE g.site_id = json_extract(?1, '$[0]') GROUP BY 1, 2, 3 ORDER BY n DESC`),
    run(`${base}SELECT source AS name, source_kind AS kind, count(*) AS n FROM v GROUP BY 1, 2`),
  ]);
  const visits = new Map(all!.results.map(r => [`${r.kind} ${r.name}`, r.n as number])), total = [...visits.values()].reduce((a, n) => a + n, 0);
  return (list!.results as unknown as Goal[]).map(g => {
    const sources = hits!.results.filter(h => h.id === g.id).map(h => ({ name: h.name as string, kind: h.kind as string, n: h.n as number, visits: visits.get(`${h.kind} ${h.name}`) ?? 0 }));
    return { ...g, visits: total, reached: sources.reduce((a, s) => a + s.n, 0), sources };
  });
}
const text = (v: unknown, max: number) => typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : undefined;
const randomId = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
const digest = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
export async function addGoal(db: D1Database, site: string, body: unknown): Promise<Goal | { error: string }> {
  const b = (body ?? {}) as Record<string, unknown>, name = text(b.name, 60), target = text(b.target, 300), kind = b.kind;
  if (!name || !target || (kind !== "event" && kind !== "page") || (kind === "event" && target.length > 80)) return { error: "bad_goal" };
  const goal: Goal = { id: randomId(8), name, kind, target };
  const done = await db.prepare("INSERT INTO goals (site_id, id, name, kind, target) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT count(*) FROM goals WHERE site_id = ?1) < 20").bind(site, goal.id, name, kind, target).run();
  return done.meta?.changes === 0 ? { error: "too_many_goals" } : goal;
}

/** The secret is shown once, inside the link; only its digest is stored. */
export async function addShare(db: D1Database, site: string, body: unknown, now: number): Promise<{ key: string } | { error: string }> {
  const name = text((body as Record<string, unknown> | null)?.name, 60); if (!name) return { error: "bad_name" };
  const key = randomId(16); await db.prepare("INSERT INTO shares (digest, site_id, name, created) VALUES (?, ?, ?, ?)").bind(await digest(key), site, name, now).run();
  return { key };
}
export async function sharedReport(db: D1Database, key: string, partsOf: (id: string) => string[], make: (sites: string[]) => Promise<Report>): Promise<Shared | undefined> {
  if (!/^[0-9a-f]{32}$/.test(key)) return undefined;
  const { results } = await db.prepare("SELECT site_id, name FROM shares WHERE digest = ?").bind(await digest(key)).all<{ site_id: string; name: string }>();
  const share = results[0], sites = share ? partsOf(share.site_id) : []; if (!share || !sites.length) return undefined;
  const r = await make(sites);
  // Private game rooms are open to anyone who has their address, so it stays out of a report others can read.
  const open = <T extends { name: string }>(l: T[]) => l.filter(p => !/\/room-/i.test(p.name)).slice(0, 20);
  return { site: share.site_id, name: share.name, report: { ...r, pages: open(r.pages), entries: open(r.entries), exits: open(r.exits), events: [], campaigns: [] } satisfies Report };
}

const MAX_TAPS = 6000;
/** One page: how far people read, where they tapped, and what they opened before and after. */
export async function onePage(db: D1Database, all: Record<string, Site>, sites: string[], name: string, from: number, to: number): Promise<PageDetail | undefined> {
  const cut = name.indexOf("/"), host = name.slice(0, cut), path = name.slice(cut); if (cut < 0 || name.length > 1200) return undefined;
  const site = host ? sites.slice(1).find(s => new URL(originOf(all[s]!)).host === host) : sites[0]; if (!site) return undefined;
  const at = (sql: string) => db.prepare(sql).bind(site, from, to, path);
  const mine = "FROM leaves WHERE site_id = ?1 AND path = ?4 AND at >= ?2 AND at <= ?3";
  const steps = `WITH s AS (SELECT path, session_id, lag(path) OVER w AS before, lead(path) OVER w AS after FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview' WINDOW w AS (PARTITION BY session_id ORDER BY client_ts, event_id)) `;
  const res = await db.batch<Row>([
    at(`SELECT count(*) AS views, count(DISTINCT session_id) AS visits, max(page_title) AS title FROM events WHERE site_id = ?1 AND path = ?4 AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview'`),
    at(`SELECT device, scroll, count(*) AS n, sum(seconds) AS seconds ${mine} GROUP BY 1, 2`),
    at(`SELECT device, taps, rage, dead ${mine} AND (taps IS NOT NULL OR rage IS NOT NULL OR dead IS NOT NULL) ORDER BY at DESC LIMIT 2000`),
    at(`${steps}SELECT before AS name, count(*) AS n FROM s WHERE path = ?4 AND before IS NOT ?4 GROUP BY 1 ORDER BY n DESC, name LIMIT 12`),
    at(`${steps}SELECT after AS name, count(*) AS n FROM s WHERE path = ?4 AND after IS NOT ?4 GROUP BY 1 ORDER BY n DESC, name LIMIT 12`),
    at(`SELECT next AS name, count(*) AS n ${mine} AND next IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 12`),
  ]);
  const rows = <T,>(i: number) => res[i]!.results as T[];
  const seen = rows<{ views: number; visits: number; title: string | null }>(0)[0]!; if (!seen.views) return undefined;
  const full = (n: string | null) => n === null ? null : host + n;
  // Tablets show the wide layout, so they are counted with laptops.
  const device = (small: boolean) => {
    const mineOnly = <T extends { device: string }>(l: T[]) => l.filter(r => (r.device === "mobile") === small);
    const depth = mineOnly(rows<{ device: string; scroll: number; n: number; seconds: number }>(1)), n = depth.reduce((a, r) => a + r.n, 0);
    const reach = Array.from({ length: 101 }, (_, p) => n ? Math.round(depth.reduce((a, r) => a + (r.scroll >= p ? r.n : 0), 0) / n * 1000) / 10 : 0);
    const tapped = mineOnly(rows<{ device: string; taps: string | null; rage: string | null; dead: string | null }>(2));
    const all = (key: "taps" | "rage" | "dead") => { const out: [number, number][] = []; for (const r of tapped) { if (out.length >= MAX_TAPS) break; if (r[key]) out.push(...JSON.parse(r[key]) as [number, number][]); } return out.slice(0, MAX_TAPS); };
    return { n, reach, taps: all("taps"), rage: all("rage"), dead: all("dead"), seconds: n ? depth.reduce((a, r) => a + r.seconds, 0) / n : null };
  };
  const steps2 = (i: number) => rows<{ name: string | null; n: number }>(i).map(r => ({ name: full(r.name), n: r.n }));
  return { name, url: originOf(all[site]!) + path, title: seen.title, views: seen.views, visits: seen.visits, phone: device(true), wide: device(false), before: steps2(3), after: steps2(4), out: rows<{ name: string; n: number }>(5) };
}

export const alerts = async (db: D1Database, sites: string[]): Promise<Alert[]> =>
  (await db.prepare("SELECT id, at, kind, title, detail FROM alerts WHERE site_id = ?1 ORDER BY at DESC LIMIT 50").bind(sites[0]).all()).results as unknown as Alert[];

const n = new Intl.NumberFormat("en"), views = (x: number) => `${n.format(x)} ${x === 1 ? "view" : "views"}`;
/** Hourly. Compares the last hours with the same hours on the days before, and stores (then sends) what stands out. */
export async function check(env: Pick<Env, "DB" | "ALERT_URL"> & Partial<Pick<Env, "SITES">>, sites: string[], now: number): Promise<Alert[]> {
  const { DB: db } = env, run = runner(db, sites, now - 8 * DAY, now), found: Omit<Alert, "at">[] = [], day = new Date(now).toISOString().slice(0, 10);
  const [quiet, busy] = await db.batch<Row>([
    // Views in the last 6 hours, and the usual number for these 6 hours over the 7 days before.
    run(`SELECT site_id, replace(max(origin), 'https://', '') AS host, sum(received_at > ?3 - ${6 * HOUR}) AS now, sum(received_at <= ?3 - ${DAY} AND (?3 - received_at) % ${DAY} < ${6 * HOUR}) / 7.0 AS usual ${VIEWS} AND event_type = 'pageview' GROUP BY 1`),
    run(`SELECT ${PAGE} AS name, sum(received_at > ?3 - ${HOUR}) AS now, sum(received_at <= ?3 - ${HOUR}) / 191.0 AS usual ${VIEWS} AND event_type = 'pageview' GROUP BY 1 HAVING now >= 30 AND now > 4 * usual ORDER BY now DESC LIMIT 3`),
  ]);
  for (const r of quiet!.results as { site_id: string; host: string; now: number; usual: number }[]) {
    if (r.usual >= 10 && r.now === 0) found.push({ id: `silent ${r.site_id} ${day}`, kind: "silent", title: `No visits from ${r.host} for 6 hours`, detail: `There are usually about ${n.format(Math.round(r.usual))} views at this time. Check that the site is up and still has the Kliqbaits line.` });
    else if (r.usual >= 40 && r.now < r.usual * 0.35) found.push({ id: `drop ${r.site_id} ${day}`, kind: "drop", title: `${r.host} is much quieter than usual`, detail: `${views(r.now)} in 6 hours, against about ${n.format(Math.round(r.usual))} normally.` });
  }
  for (const r of busy!.results as { name: string; now: number; usual: number }[])
    found.push({ id: `rise ${day} ${r.name}`.slice(0, 400), kind: "rise", title: "A page is taking off", detail: `${r.name} had ${views(r.now)} in the last hour.` });
  const time = new Date(now);
  if (time.getUTCDay() === 1 && time.getUTCHours() === 3) {
    const r = await report(db, sites, 7, 0, now - 4 * HOUR), t = r.totals, was = r.previous.visits, p = was ? Math.round((t.visits - was) / was * 100) : undefined;
    if (t.visits) found.push({ id: `week ${day}`, kind: "week", title: "Your week", detail: `${n.format(t.visits)} visits${p === undefined ? "" : p === 0 ? ", the same as the week before" : `, ${Math.abs(p)}% ${p > 0 ? "more" : "fewer"} than the week before`}. Most read: ${r.pages[0]?.name}. Biggest source: ${(env.SITES ? markOwn(r.sources, rootOf(env.SITES, sites[0]!)) : r.sources).find(s => s.kind !== "own")?.name ?? "Direct"}.` });
  }
  const fresh: Alert[] = [];
  for (const a of found) {
    const { meta } = await db.prepare("INSERT OR IGNORE INTO alerts (site_id, id, at, kind, title, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(sites[0], a.id, now, a.kind, a.title, a.detail).run();
    if (meta.changes) { fresh.push({ ...a, at: now }); if (env.ALERT_URL) await send(env.ALERT_URL, a.title, a.detail); }
  }
  return fresh;
}
/** Works with Slack ("text"), Discord ("content") and ntfy (plain body with a Title header). */
async function send(url: string, title: string, detail: string): Promise<void> {
  const chat = /slack\.com|discord(app)?\.com/.test(url);
  try {
    const res = await fetch(url, chat ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(url.includes("slack") ? { text: `*${title}*\n${detail}` } : { content: `**${title}**\n${detail}`, allowed_mentions: { parse: [] } }) } : { method: "POST", headers: { title }, body: detail });
    if (!res.ok) console.error("kliqbaits: alert not delivered", res.status);
  } catch { console.error("kliqbaits: alert not delivered"); }
}

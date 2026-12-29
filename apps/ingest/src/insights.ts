import type { Env, Site } from "./index.ts";
import { originOf, rootOf } from "./index.ts";
import { addDays, dayOf, dayStart } from "./day.ts";
import { daysReport } from "./history.ts";
import { onePageTotals } from "./reading.ts";
import { why } from "./posts.ts";
import { HUMAN, markOwn, PAGE, SITES } from "./report.ts";
import type { Alert, Goal, GoalResult, PageDetail, Report, Shared } from "./types.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR;
const VIEWS = `FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN}`;
type Row = Record<string, unknown>;
const runner = (db: D1Database, sites: string[], from: number, to: number) => (sql: string, ...more: unknown[]) => db.prepare(sql).bind(JSON.stringify(sites), from, to, ...more);

const goalMatch = "((g.kind = 'event' AND e.event_type = 'custom' AND e.event_name = g.target) OR (g.kind = 'page' AND e.event_type = 'pageview' AND CASE WHEN substr(g.target, -1) = '*' THEN substr(e.page, 1, length(g.target) - 1) = substr(g.target, 1, length(g.target) - 1) ELSE e.page = g.target END))";
/** Visits that reached each goal, and the source each of those visits came from. */
export async function goals(db: D1Database, sites: string[], from: number, to: number): Promise<GoalResult[]> {
  const { results: list } = await db.prepare("SELECT id, name, kind, target FROM goals WHERE site_id = ?1 ORDER BY name").bind(sites[0]).all<Row>(); if (!list.length) return [];
  // A goal can be new, so its past isn't summed up: this reads the visits themselves, once.
  const run = runner(db, sites, from, to), base = `WITH e AS MATERIALIZED (SELECT session_id, event_type, event_name, ${PAGE} AS page, client_ts, source, source_kind ${VIEWS}), v AS (SELECT session_id, min(client_ts), coalesce(source, 'Direct') AS source, coalesce(source_kind, 'direct') AS source_kind FROM e GROUP BY session_id) `;
  const [hits, all] = await db.batch<Row>([
    run(`${base}SELECT g.id, v.source AS name, v.source_kind AS kind, count(DISTINCT v.session_id) AS n FROM goals g JOIN e ON ${goalMatch} JOIN v USING (session_id) WHERE g.site_id = json_extract(?1, '$[0]') GROUP BY 1, 2, 3 ORDER BY n DESC`),
    run(`${base}SELECT source AS name, source_kind AS kind, count(*) AS n FROM v GROUP BY 1, 2`),
  ]);
  const visits = new Map(all!.results.map(r => [`${r.kind} ${r.name}`, r.n as number])), total = [...visits.values()].reduce((a, n) => a + n, 0);
  return (list as unknown as Goal[]).map(g => {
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

const MAX_TAPS = 6000, MAX_STEPS = 5000;
/** One page: how far people read, where they tapped, and what they opened before and after. */
export async function onePage(db: D1Database, all: Record<string, Site>, sites: string[], name: string, from: number, to: number, offset = 0): Promise<PageDetail | undefined> {
  const cut = name.indexOf("/"), host = name.slice(0, cut), path = name.slice(cut); if (cut < 0 || name.length > 1200) return undefined;
  const site = host ? sites.slice(1).find(s => new URL(originOf(all[s]!)).host === host) : sites[0]; if (!site) return undefined;
  const at = (sql: string) => db.prepare(sql).bind(site, from, to, path);
  // The plus keeps D1 on the way by page: by time it would go through every page.
  const mine = "FROM leaves WHERE site_id = ?1 AND path = ?4 AND +at >= ?2 AND +at <= ?3";
  const steps = (way: string) => `SELECT * FROM (SELECT '${way}' AS what, ${way} AS name, count(*) AS n FROM s WHERE path = ?4 AND ${way} IS NOT ?4 GROUP BY 2 ORDER BY n DESC, name LIMIT 12)`;
  const seen = await onePageTotals(db, site, path, from, to, offset); if (!seen.views) return undefined;
  // What people opened before and after comes from the latest page views, which says as much as all of them.
  const res = await db.batch<Row>([
    at(`WITH s AS MATERIALIZED (SELECT path, lag(path) OVER w AS before, lead(path) OVER w AS after FROM (SELECT path, session_id, client_ts, event_id FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview' ORDER BY received_at DESC LIMIT ${MAX_STEPS}) WINDOW w AS (PARTITION BY session_id ORDER BY client_ts, event_id))
      SELECT 'all' AS what, NULL AS name, count(*) AS n FROM s UNION ALL ${steps("before")} UNION ALL ${steps("after")}`),
    at(`SELECT device, scroll, count(*) AS n, sum(seconds) AS seconds ${mine} GROUP BY 1, 2`),
    at(`SELECT device, taps, rage, dead ${mine} AND (taps IS NOT NULL OR rage IS NOT NULL OR dead IS NOT NULL) ORDER BY at DESC LIMIT 2000`),
    at(`SELECT next AS name, count(*) AS n ${mine} AND next IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 12`),
  ]);
  const rows = <T,>(i: number) => res[i]!.results as T[];
  const around = rows<{ what: string; name: string | null; n: number }>(0);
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
  const side = (what: string) => around.filter(r => r.what === what).map(r => ({ name: full(r.name), n: r.n }));
  return { name, url: originOf(all[site]!) + path, title: seen.title, views: seen.views, visits: seen.visits, ...(around.find(r => r.what === "all")!.n >= MAX_STEPS && { latest: MAX_STEPS }), phone: device(true), wide: device(false), before: side("before"), after: side("after"), out: rows<{ name: string; n: number }>(3) };
}

export const alerts = async (db: D1Database, sites: string[]): Promise<Alert[]> =>
  (await db.prepare("SELECT id, at, kind, title, detail FROM alerts WHERE site_id = ?1 ORDER BY at DESC LIMIT 50").bind(sites[0]).all()).results as unknown as Alert[];

const n = new Intl.NumberFormat("en"), views = (x: number) => `${n.format(x)} ${x === 1 ? "view" : "views"}`;
/** Hourly. Compares the last hours with the same hours on the days before, and stores (then sends) what stands out. */
export async function check(env: Pick<Env, "DB" | "ALERT_URL" | "SITES">, sites: string[], now: number, offset = 0): Promise<Alert[]> {
  const { DB: db } = env, ids = JSON.stringify(sites), found: Omit<Alert, "at">[] = [], day = new Date(now).toISOString().slice(0, 10), hosts = Object.fromEntries(sites.map(s => [s, new URL(originOf(env.SITES[s]!)).host]));
  // The last six full hours, by the clock the daily totals use.
  const today = dayOf(now, offset), hour = Math.floor((now - dayStart(today, offset)) / HOUR), end = dayStart(today, offset) + hour * HOUR;
  const [recent, before, busy] = await db.batch<Row>([
    db.prepare(`SELECT site_id, count(*) AS n FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at < ?3 AND ${HUMAN} AND event_type = 'pageview' GROUP BY 1`).bind(ids, end - 6 * HOUR, end),
    // The usual number for these hours over the seven days before. Hours before midnight belong to the day before.
    db.prepare(`SELECT site_id, sum(views) / 7.0 AS n FROM daily WHERE ${SITES} AND dim = 'hour' AND ((day >= ?2 AND day < ?4 AND name + 0 >= ?5 AND name + 0 < ?6) OR (day >= ?3 AND day < ?7 AND name + 0 >= ?5 + 24)) GROUP BY 1`).bind(ids, addDays(today, -7), addDays(today, -8), today, hour - 6, hour, addDays(today, -1)),
    db.prepare(`SELECT site_id, path, ${PAGE} AS name, count(*) AS now FROM events WHERE ${SITES} AND received_at > ?2 AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview' GROUP BY 1, 2 HAVING count(*) >= 30 ORDER BY now DESC LIMIT 20`).bind(ids, now - HOUR, now),
  ]);
  const last = new Map(recent!.results.map(r => [r.site_id, r.n as number])), hot = busy!.results as { site_id: string; path: string; name: string; now: number }[];
  const usual = hot.length ? new Map((await db.prepare(`SELECT site_id, name, sum(views) / 168.0 AS n FROM daily WHERE ${SITES} AND dim = 'page' AND day >= ?2 AND day < ?3 AND name IN (SELECT value FROM json_each(?4)) GROUP BY 1, 2`).bind(ids, addDays(today, -7), today, JSON.stringify(hot.map(h => h.path))).all<{ site_id: string; name: string; n: number }>()).results.map(r => [r.site_id + r.name, r.n])) : undefined;
  for (const r of (before!.results as { site_id: string; n: number }[]).map(b => ({ site_id: b.site_id, host: hosts[b.site_id]!, usual: b.n, now: last.get(b.site_id) ?? 0 }))) {
    if (r.usual >= 10 && r.now === 0) found.push({ id: `silent ${r.site_id} ${day}`, kind: "silent", title: `No visits from ${r.host} for 6 hours`, detail: `There are usually about ${n.format(Math.round(r.usual))} views at this time. Check that the site is up and still has the Kliqbaits line.` });
    else if (r.usual >= 40 && r.now < r.usual * 0.35) found.push({ id: `drop ${r.site_id} ${day}`, kind: "drop", title: `${r.host} is much quieter than usual`, detail: `${views(r.now)} in 6 hours, against about ${n.format(Math.round(r.usual))} normally.` });
  }
  for (const r of hot.filter(h => h.now > 4 * (usual?.get(h.site_id + h.path) ?? 0)).slice(0, 3)) {
    // Said once a day per page, so the reason is only looked up for a new one.
    const id = `rise ${day} ${r.name}`.slice(0, 400); if ((await db.prepare("SELECT 1 FROM alerts WHERE site_id = ? AND id = ?").bind(sites[0], id).all()).results.length) continue;
    found.push({ id, kind: "rise", title: "A page is taking off", detail: `${r.name} had ${views(r.now)} in the last hour. ${await why(db, sites[0]!, rootOf(env.SITES, sites[0]!), r.site_id, r.path, now)}`.trim() });
  }
  const time = new Date(now);
  if (time.getUTCDay() === 1 && time.getUTCHours() === 3) {
    const r = await daysReport(db, sites, hosts, 7, offset, dayStart(today, offset) - 1), t = r.totals, was = r.previous.visits, p = was ? Math.round((t.visits - was) / was * 100) : undefined;
    if (t.visits) found.push({ id: `week ${day}`, kind: "week", title: "Your week", detail: `${n.format(t.visits)} visits${p === undefined ? "" : p === 0 ? ", the same as the week before" : `, ${Math.abs(p)}% ${p > 0 ? "more" : "fewer"} than the week before`}. Most read: ${r.pages[0]?.name}. Biggest source: ${markOwn(r.sources, rootOf(env.SITES, sites[0]!)).find(s => s.kind !== "own")?.name ?? "Direct"}.` });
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

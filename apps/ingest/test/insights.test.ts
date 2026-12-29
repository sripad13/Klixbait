import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { addGoal, addShare, check, goals, onePage, sharedReport } from "../src/insights.ts";
import { games, insights } from "../src/reading.ts";
import { rollUp } from "../src/history.ts";
import { report } from "../src/report.ts";

const SITE = "https://a.example", GAMES = "https://games.a.example", SITES = { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS = ["site_a", "site_g"];
const NOW = Date.UTC(2026, 11, 28, 3, 41), HOUR = 3_600_000, DAY = 24 * HOUR, FROM = NOW - 7 * DAY;
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_events.sql", "0002_context.sql", "0003_insights.sql", "0004_history.sql", "0005_signals.sql", "0006_accounts.sql", "0007_import.sql", "0008_summaries.sql", "0009_posts.sql"]) db.exec(readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }),
  });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never };
}
let n = 0;
function add(db: DatabaseSync, o: Record<string, unknown>) {
  const at = (o.at ?? NOW - HOUR) as number, row: Record<string, unknown> = { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s1", client_ts: at, received_at: at, url: "", path: "/", origin: SITE, user_agent: "", ...o };
  delete row.at; const k = Object.keys(row); db.prepare(`INSERT INTO events (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]);
}
const left = (db: DatabaseSync, o: Record<string, unknown>) => {
  const row: Record<string, unknown> = { site_id: "site_a", path: "/", view_id: "v" + ++n, at: NOW - HOUR, origin: SITE, device: "mobile", scroll: 50, seconds: 30, ...o };
  const k = Object.keys(row); db.prepare(`INSERT INTO leaves (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]);
};
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1";
const send = (body: unknown, env: object, origin = SITE) => worker.fetch(new Request("https://k.example/v1/collect", { method: "POST", headers: { origin, "content-type": "text/plain", "user-agent": UA }, body: JSON.stringify(body) }), { SITES, ...env } as never);
const leave = (o = {}) => ({ v: 1, id: "view-0001", site: "site_a", url: SITE + "/a", path: "/a", scroll: 40, seconds: 12, taps: [[-20, 512]], ...o });

test("a page view that ends is stored once, and a later message updates it", async () => {
  const { db, DB } = d1();
  assert.equal((await send({ leave: leave({ lcp: 900 }) }, { DB })).status, 202);
  await send({ leave: leave({ scroll: 90, seconds: 40, taps: [[-20, 512], [5, 9000]], next: GAMES + "/solo-run/?x=1" }) }, { DB });
  await send({ leave: leave({ scroll: 10, seconds: 5 }) }, { DB });
  const rows = db.prepare("SELECT path, device, scroll, seconds, taps FROM leaves").all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ path: "/a", device: "mobile", scroll: 90, seconds: 40, taps: "[[-20,512]]" }]);
});
test("links to other people's sites keep only the address", async () => {
  const { db, DB } = d1();
  await send({ leave: leave({ next: "https://other.example/private/x?token=1" }) }, { DB });
  await send({ leave: leave({ id: "view-0002", next: GAMES + "/solo-run/?x=1" }) }, { DB });
  assert.deepEqual(db.prepare("SELECT next FROM leaves ORDER BY view_id").all().map(r => r.next), ["other.example", "games.a.example/solo-run/"]);
});
test("bad reading data is refused", async () => {
  const { db, DB } = d1();
  for (const bad of [{ scroll: 101 }, { seconds: -1 }, { taps: [["a", 1]] }, { taps: Array(41).fill([0, 0]) }, { site: "site_g" }, { path: "/b" }, { url: "https://b.example/a" }, { id: "x" }, { taps: [[1, 2, 3]] }])
    assert.equal((await send({ leave: leave(bad) }, { DB })).status, 400, JSON.stringify(bad));
  assert.equal((await send(null, { DB })).status, 400);
  assert.equal(db.prepare("SELECT count(*) AS n FROM leaves").get()!.n, 0);
});
const event = { v: 1, id: "event-0001", site: "site_a", type: "pageview", name: "pageview", session: "s", ts: NOW, url: SITE + "/a", path: "/a" };
test("events go straight to the database, and to the queue only when that fails", async () => {
  const { db, DB } = d1(); const queued: unknown[] = [], EVENTS_QUEUE = { send: async (m: unknown) => { queued.push(m); } };
  assert.equal((await send({ events: [event] }, { DB, EVENTS_QUEUE })).status, 202);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get()!.n, 1); assert.equal(queued.length, 0);
  const broken = { prepare: () => { throw new Error("down"); } };
  assert.equal((await send({ events: [event] }, { DB: broken, EVENTS_QUEUE })).status, 202); assert.equal(queued.length, 1);
});

test("reading, speed, authors and broken links are summed up per page", async () => {
  const { db, DB } = d1();
  const by = (author: string) => JSON.stringify({ author, section: "Football" });
  add(db, { path: "/a", properties: by("Asha") }); add(db, { path: "/a", session_id: "s2", properties: by("Asha") }); add(db, { path: "/b", properties: by("Ravi") });
  add(db, { path: "/gone", properties: '{"missing":true}', referrer: SITE + "/a" });
  [1000, 2000, 3000, 9000].forEach((lcp, i) => left(db, { path: "/a", lcp, scroll: i < 1 ? 100 : 40 })); left(db, { path: "/b", scroll: 80, seconds: 90 });
  const r = await insights(DB, IDS, FROM, NOW), a = r.pages.find(p => p.name === "/a")!;
  assert.deepEqual([a.n, a.scroll, a.most, a.lcp, a.timed], [4, 55, 0.25, 3000, 4]);
  assert.equal(r.pages.find(p => p.name === "/b")!.lcp, null); assert.equal(r.speed.lcp, 3000);
  assert.deepEqual(r.authors.map(g => [g.name, g.pages, g.n, g.scroll]), [["Asha", 1, 2, 55], ["Ravi", 1, 1, 80]]);
  assert.deepEqual(r.sections.map(g => [g.name, g.pages, g.n, g.scroll]), [["Football", 2, 3, 60]]);
  assert.deepEqual(r.missing.map(m => [m.name, m.n, m.source]), [["/gone", 1, "a.example/a"]]);
});
test("nothing recorded gives empty lists, not errors", async () => {
  const { DB } = d1(); const r = await insights(DB, IDS, FROM, NOW);
  assert.deepEqual([r.pages, r.authors, r.missing, r.speed.lcp], [[], [], [], null]);
  assert.deepEqual(await games(DB, IDS, FROM, NOW), []); assert.deepEqual(await goals(DB, IDS, FROM, NOW), []); assert.equal(await onePage(DB, SITES, IDS, "/x", FROM, NOW), undefined);
});

test("games count players, replays, finishes and shares", async () => {
  const { db, DB } = d1(), g = { site_id: "site_g", origin: GAMES, path: "/solo-run/" }, ev = (session_id: string, event_name: string) => add(db, { ...g, session_id, event_type: "custom", event_name });
  for (const s of ["p1", "p2", "p3"]) add(db, { ...g, session_id: s });
  ev("p1", "game_start"); ev("p1", "game_end"); ev("p1", "game_start"); ev("p1", "game_start"); ev("p2", "game_start"); ev("p2", "game_share"); add(db, { path: "/article" });
  assert.deepEqual((await games(DB, IDS, FROM, NOW)).map(x => ({ ...x })), [{ name: "games.a.example/solo-run/", visits: 3, players: 2, starts: 4, ends: 1, shares: 1, replays: 2, repeaters: 1 }]);
});

test("goals count visits once and credit the first source", async () => {
  const { db, DB } = d1();
  add(db, { session_id: "x", at: NOW - 3 * HOUR, source: "Google", source_kind: "search" }); add(db, { session_id: "x", at: NOW - 2 * HOUR, path: "/shop/1" }); add(db, { session_id: "x", path: "/shop/2" });
  add(db, { session_id: "y" }); add(db, { session_id: "y", event_type: "custom", event_name: "signup" }); add(db, { session_id: "z", path: "/shopping" });
  await addGoal(DB, "site_a", { name: "Shop", kind: "page", target: "/shop/*" }); await addGoal(DB, "site_a", { name: "Sign up", kind: "event", target: "signup" });
  assert.deepEqual(await addGoal(DB, "site_a", { name: "", kind: "page", target: "/" }), { error: "bad_goal" });
  const r = await goals(DB, IDS, FROM, NOW);
  assert.deepEqual(r.map(g => [g.name, g.visits, g.reached, g.sources.map(s => [s.name, s.n, s.visits])]), [["Shop", 3, 1, [["Google", 1, 1]]], ["Sign up", 3, 1, [["Direct", 1, 2]]]]);
});

test("one page shows reach, taps by device and the steps around it", async () => {
  const { db, DB } = d1();
  add(db, { session_id: "x", at: NOW - 3 * HOUR, path: "/" }); add(db, { session_id: "x", at: NOW - 2 * HOUR, path: "/a" }); add(db, { session_id: "x", path: "/c" }); add(db, { session_id: "y", path: "/a" });
  left(db, { path: "/a", scroll: 100, taps: "[[1,2],[3,4]]" }); left(db, { path: "/a", scroll: 50, next: "games.a.example/solo-run/" }); left(db, { path: "/a", device: "desktop", taps: "[[9,9]]" });
  const p = (await onePage(DB, SITES, IDS, "/a", FROM, NOW))!;
  assert.deepEqual([p.views, p.phone.n, p.phone.reach[50], p.phone.reach[51], p.phone.taps, p.wide.taps], [2, 2, 100, 50, [[1, 2], [3, 4]], [[9, 9]]]);
  assert.deepEqual([p.before, p.after, p.out], [[{ name: null, n: 1 }, { name: "/", n: 1 }], [{ name: null, n: 1 }, { name: "/c", n: 1 }], [{ name: "games.a.example/solo-run/", n: 1 }]].map(l => l.map(x => ({ ...x }))));
  assert.equal(await onePage(DB, SITES, IDS, "b.example/a", FROM, NOW), undefined);
});

test("alerts fire once for silence and for a page taking off", async () => {
  const { db, DB } = d1();
  for (let d = 1; d <= 7; d++) for (let i = 0; i < 12; i++) add(db, { at: NOW - d * DAY - HOUR - i * 60_000, session_id: `q${d}${i}` });
  for (let i = 0; i < 40; i++) add(db, { site_id: "site_g", origin: GAMES, path: "/hot/", session_id: "h" + i, at: NOW - 60_000 });
  await rollUp(DB, IDS, 0, NOW); await rollUp(DB, IDS, 0, NOW); const first = await check({ DB, SITES }, IDS, NOW);
  assert.deepEqual(first.map(a => a.kind).sort(), ["rise", "silent", "week"]); assert.match(first.find(a => a.kind === "rise")!.detail, /games\.a\.example\/hot\/ had 40 views/);
  assert.deepEqual(await check({ DB, SITES }, IDS, NOW), []);
});
test("a site with little traffic never raises an alarm", async () => {
  const { db, DB } = d1(); add(db, { at: NOW - 2 * DAY }); await rollUp(DB, IDS, 0, NOW); assert.deepEqual((await check({ DB, SITES }, IDS, NOW + 5 * HOUR)), []);
});

test("a share link opens its own site only, hides rooms, and stops when removed", async () => {
  const { db, DB } = d1(); add(db, {}); add(db, { site_id: "site_g", origin: GAMES, path: "/ipl-auction/room-x4zbf", session_id: "r" });
  const made = await addShare(DB, "site_a", { name: "Sponsor" }, NOW) as { key: string };
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM shares").all()).includes(made.key), false);
  const get = (key: string) => sharedReport(DB, key, id => id === "site_a" ? IDS : [], ids => report(DB, ids, 7, 0, NOW));
  const r = (await get(made.key))!; assert.deepEqual([r.name, r.report.totals.visits, r.report.pages.map(p => p.name)], ["Sponsor", 2, ["/"]]); assert.equal(JSON.stringify(r).includes("room-"), false);
  assert.equal(await get("0".repeat(32)), undefined); assert.equal(await get("' OR 1=1 --"), undefined);
  db.exec("DELETE FROM shares"); assert.equal(await get(made.key), undefined);
});
test("the new endpoints need a login; a share link does not", async () => {
  const { DB } = d1(); const made = await addShare(DB, "site_a", { name: "S" }, NOW) as { key: string };
  const call = (path: string, init = {}) => worker.fetch(new Request("https://k.example" + path, init), { SITES, DB, DASHBOARD_PASSWORD: "correct horse battery" } as never);
  for (const p of ["insights", "games", "goals", "page", "alerts", "shares"]) assert.equal((await call(`/api/${p}?site=site_a&days=7&name=/`)).status, 401, p);
  for (const method of ["POST", "DELETE"]) for (const p of ["goals", "shares"]) assert.equal((await call(`/api/${p}?site=site_a`, { method })).status, 401, method + p);
  assert.equal((await call("/api/shared?days=7", { headers: { "x-share": made.key } })).status, 200);
  assert.equal((await call("/api/shared?days=7")).status, 404);
});
test("the hourly timer checks every hour and never keeps a city longer than a day", async () => {
  const { db, DB } = d1(), city = () => db.prepare("SELECT city FROM events WHERE event_id = 'old'").get()!.city;
  add(db, { event_id: "old", at: NOW - 19 * HOUR + 60_000, city: "Delhi" });
  for (let i = 0; i < 40; i++) add(db, { path: "/hot/", session_id: "h" + i, at: NOW + 5 * HOUR - 60_000 });
  const tick = (at: number) => worker.scheduled({ scheduledTime: at, cron: "41 * * * *" } as never, { DB, SITES } as never);
  await tick(NOW + 3 * HOUR); assert.equal(city(), "Delhi"); await tick(NOW + 5 * HOUR); assert.equal(city(), null); assert.equal(db.prepare("SELECT count(*) AS n FROM alerts WHERE kind = 'rise'").get()!.n, 1);
});

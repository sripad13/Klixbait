import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { addNote, daysReport, lastYear, notes, rollUp } from "../src/history.ts";
import { addDays, dayOf, dayPart, dayStart } from "../src/day.ts";
import { onePage } from "../src/insights.ts";
import { insights } from "../src/reading.ts";
import { report } from "../src/report.ts";
const yearReport = (db: D1Database, ids: string[], hosts: Record<string, string>, offset: number, now: number) => daysReport(db, ids, hosts, 365, offset, now);

const SITE = "https://a.example", GAMES = "https://g.example", SITES = { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS = ["site_a", "site_g"], HOSTS = { site_a: "a.example", site_g: "g.example" }, IST = 330;
const NOW = Date.UTC(2026, 11, 28, 6), HOUR = 3_600_000, DAY = 24 * HOUR;
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_events", "0002_context", "0003_insights", "0004_history", "0005_signals", "0006_accounts", "0007_import", "0008_summaries", "0009_posts"]) db.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => /^\s*INSERT/.test(sql) ? (db.prepare(sql).run(...args as never[]), { results: [] }) : { results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) },
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }),
  });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never };
}
let n = 0;
function add(db: DatabaseSync, o: Record<string, unknown>) {
  const at = (o.at ?? NOW - HOUR) as number, row: Record<string, unknown> = { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s" + n, client_ts: at, received_at: at, url: "", path: "/", origin: SITE, user_agent: "", ...o };
  delete row.at; const k = Object.keys(row); db.prepare(`INSERT INTO events (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]);
}
const day = (db: DatabaseSync, site: string, day: string, visits: number) => db.prepare("INSERT INTO daily VALUES (?, 'total', ?, '', '', ?, ?, 0, 0, 0)").run(site, day, visits, visits * 2);

test("days follow the owner's midnight", () => {
  assert.equal(dayOf(Date.UTC(2026, 11, 26, 19), IST), "2026-12-27"); assert.equal(dayOf(Date.UTC(2026, 11, 26, 18), IST), "2026-12-26");
  assert.equal(dayOf(dayStart("2026-12-27", IST), IST), "2026-12-27"); assert.equal(dayOf(dayStart("2026-12-27", IST) - 1, IST), "2026-12-26"); assert.equal(addDays("2027-02-28", 1), "2027-03-01");
});
test("finished days are totalled once, never today, and gaps catch up", async () => {
  const { db, DB } = d1();
  add(db, { at: NOW - 3 * DAY, session_id: "x", source: "Google", source_kind: "search", country: "IN" }); add(db, { at: NOW - 3 * DAY + 60_000, session_id: "x", path: "/b" }); add(db, { at: NOW - 3 * DAY, session_id: "y" }); add(db, {});
  assert.equal(await rollUp(DB, IDS, IST, NOW), 3); assert.equal(await rollUp(DB, IDS, IST, NOW), 0, "second run finds nothing to do");
  const total = db.prepare("SELECT day, visits, views, bounces, seconds, timed FROM daily WHERE dim = 'total' ORDER BY day").all().map(r => ({ ...r }));
  assert.deepEqual(total, [{ day: "2026-12-25", visits: 2, views: 3, bounces: 1, seconds: 60, timed: 1 }, { day: "2026-12-26", visits: 0, views: 0, bounces: 0, seconds: 0, timed: 0 }, { day: "2026-12-27", visits: 0, views: 0, bounces: 0, seconds: 0, timed: 0 }]);
  assert.deepEqual(db.prepare("SELECT name, visits FROM daily WHERE dim = 'exit' ORDER BY name").all().map(r => [r.name, r.visits]), [["/", 1], ["/b", 1]]);
});
test("a long gap is filled a few days at a time", async () => {
  const { db, DB } = d1(); add(db, { at: NOW - 12 * DAY }); const runs = [];
  for (let i = 0; i < 4; i++) runs.push(await rollUp(DB, ["site_a"], IST, NOW)); assert.deepEqual(runs, [5, 5, 2, 0]);
});
test("the year adds totals and today's events, and matches the events themselves", async () => {
  const { db, DB } = d1();
  for (let d = 0; d < 20; d++) for (let i = 0; i <= d % 4; i++) { const s = `v${d}-${i}`; add(db, { at: NOW - d * DAY, session_id: s, source: i ? "Google" : null, source_kind: i ? "search" : null, device: "mobile" }); if (i === 1) add(db, { at: NOW - d * DAY + 30_000, session_id: s, path: "/b" }); }
  add(db, { site_id: "site_g", origin: GAMES, path: "/solo/" }); add(db, { site_id: "site_g", origin: GAMES, path: "/solo/", at: NOW - 2 * DAY, event_type: "custom", event_name: "game_start" });
  for (let i = 0; i < 6; i++) await rollUp(DB, IDS, IST, NOW);
  const year = await yearReport(DB, IDS, HOSTS, IST, NOW), live = await report(DB, IDS, 90, IST, NOW), flat = (l: { name: string; n: number }[]) => l.map(x => [x.name, x.n]).sort();
  assert.deepEqual(year.totals, { ...live.totals });
  for (const k of ["pages", "sources", "entries", "exits", "devices", "sites", "events"] as const) assert.deepEqual(flat(year[k]), flat(live[k]), k);
  assert.equal(year.series.length, 12); assert.equal(year.series.at(-1)!.visits, live.totals.visits); assert.ok(year.pages.some(p => p.name === "g.example/solo/"));
});
test("yesterday is counted in the hour before it has been totalled", async () => {
  const { db, DB } = d1(); add(db, { at: NOW - 2 * DAY }); await rollUp(DB, ["site_a"], IST, NOW - DAY); add(db, { at: NOW - DAY }); add(db, {});
  assert.equal((await yearReport(DB, ["site_a"], HOSTS, IST, NOW)).totals.visits, 3);
});
test("the year and shorter periods compare with the same days a year earlier", async () => {
  const { db, DB } = d1(); day(db, "site_a", "2025-12-20", 40); day(db, "site_g", "2025-12-28", 5); day(db, "site_a", "2025-12-29", 1000); day(db, "site_a", "2024-12-31", 7);
  // Today isn't over, so only as much of the same day a year ago counts.
  const part = Math.round(5 * dayPart(NOW, IST)); assert.ok(part > 0 && part < 5);
  assert.equal((await yearReport(DB, IDS, HOSTS, IST, NOW)).previous.visits, 40 + part); assert.equal((await lastYear(DB, IDS, NOW - 10 * DAY, NOW, IST))!.visits, 40 + part); assert.equal(await lastYear(DB, IDS, NOW - 700 * DAY, NOW - 690 * DAY, IST), null);
});
test("an empty site has an empty year", async () => {
  const r = await yearReport(d1().DB, IDS, HOSTS, IST, NOW); assert.deepEqual([r.totals.visits, r.previous.visits, r.pages, r.sites], [0, 0, [], []]);
});

test("notes are checked, listed newest first and removable", async () => {
  const { DB } = d1();
  for (const bad of [null, {}, { day: "2026-12-27", text: " " }, { day: "2026-02-30", text: "x" }, { day: "27/12/2026", text: "x" }, { day: "2026-12-27", text: "x".repeat(141) }]) assert.deepEqual(await addNote(DB, "site_a", bad), { error: "bad_note" }, JSON.stringify(bad));
  await addNote(DB, "site_a", { day: "2026-12-20", text: "Redesign" }); await addNote(DB, "site_a", { day: "2026-12-27", text: " Viral post " }); await addNote(DB, "site_b", { day: "2026-12-27", text: "other" });
  assert.deepEqual((await notes(DB, "site_a")).map(x => [x.day, x.text]), [["2026-12-27", "Viral post"], ["2026-12-20", "Redesign"]]);
});
test("exit pages, article age and stuck taps are reported", async () => {
  const { db, DB } = d1(), pub = (d: string) => JSON.stringify({ published: d });
  add(db, { path: "/new", properties: pub("2026-12-28"), session_id: "p" }); add(db, { path: "/old", properties: pub("2025-01-01"), session_id: "p", at: NOW - HOUR + 1 }); add(db, { path: "/week", properties: pub("2026-12-24") });
  db.prepare("INSERT INTO leaves (site_id, path, view_id, at, origin, device, scroll, seconds, rage, dead) VALUES ('site_a', '/new', 'v', ?, ?, 'mobile', 80, 10, '[[1,2]]', '[[3,4],[5,6]]')").run(NOW - HOUR, SITE);
  const r = await insights(DB, IDS, NOW - 7 * DAY, NOW, IST);
  assert.deepEqual(r.ages.map(a => [a.name, a.pages, a.n, a.scroll]), [["First day", 1, 1, 80], ["First week", 1, 1, null], ["Older", 1, 1, null]]);
  assert.deepEqual(r.stuck.map(s => ({ ...s })), [{ name: "/new", rage: 1, dead: 2, views: 1 }]);
  const page = (await onePage(DB, SITES, IDS, "/new", NOW - DAY, NOW))!; assert.deepEqual([page.phone.rage, page.phone.dead, page.phone.taps], [[[1, 2]], [[3, 4], [5, 6]], []]);
  assert.deepEqual((await report(DB, IDS, 7, IST, NOW)).exits.map(e => e.name).sort(), ["/old", "/week"]);
});
test("the year and notes need a login; the year is not offered where data is kept 90 days", async () => {
  const { DB } = d1(), env = { SITES, DB, TIME_OFFSET: IST, DASHBOARD_PASSWORD: "correct horse battery" }, call = (path: string, init = {}) => worker.fetch(new Request("https://k.example" + path, init), env as never);
  for (const method of ["GET", "POST", "DELETE"]) assert.equal((await call("/api/notes?site=site_a", { method })).status, 401);
  const cookie = (await call("/api/login", { method: "POST", body: JSON.stringify({ password: env.DASHBOARD_PASSWORD }) })).headers.get("set-cookie")!.split(";")[0]!, get = async (p: string) => (await call(p, { headers: { cookie } })).status;
  assert.deepEqual([await get("/api/report?site=site_a&days=365"), await get("/api/insights?site=site_a&days=365"), await get("/api/report?site=site_a&days=30"), await get("/api/notes?site=site_a")], [200, 400, 200, 200]);
});

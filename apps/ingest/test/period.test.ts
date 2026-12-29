// Today, yesterday and chosen dates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { anyReport } from "../src/index.ts";
import { dayStart } from "../src/day.ts";
import { rollUp } from "../src/history.ts";
import { games, insights } from "../src/reading.ts";
import { readPeriod } from "../src/period.ts";
const SITE = "https://a.example", SITES = { site_a: SITE }, IDS = ["site_a"], IST = 330, HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2026, 11, 28, 5, 49); // 11:19 in India
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url); for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: async (l: ReturnType<typeof stmt>[]) => { const out = []; for (const s of l) out.push(await s.all()); return out; } } as never };
}
let n = 0;
const add = (db: DatabaseSync, at: number, path = "/") => db.prepare("INSERT INTO events (site_id, event_id, schema_version, event_type, event_name, session_id, client_ts, received_at, url, path, origin, user_agent) VALUES ('site_a', ?, 1, 'pageview', 'pageview', ?, ?, ?, '', ?, ?, '')").run("e" + ++n, "s" + n, at, at, path, SITE);
const ga = (db: DatabaseSync, from: string, to: string, visits: number) => { db.prepare("INSERT INTO settings VALUES ('history:site_a', ?)").run(JSON.stringify({ from, to })); for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) db.prepare("INSERT INTO daily (site_id, dim, day, name, kind, visits, views, bounces, seconds, timed) VALUES ('site_a', 'total', ?, '', 'ga', ?, ?, 0, 0, 0)").run(new Date(t).toISOString().slice(0, 10), visits, visits * 2); };
const ask = (DB: never, text: string, offset = IST, now = NOW) => anyReport({ SITES, DB, TIME_OFFSET: IST } as never, DB, IDS, readPeriod(text, offset, IST, now, true)!, offset, now);
const TODAY = dayStart("2026-12-28", IST);

test("periods: whole days, single days and what is refused", () => {
  const p = (t: string, offset = IST, long = true) => readPeriod(t, offset, IST, NOW, long);
  assert.deepEqual([p("today")!.from, p("today")!.to, p("today")!.over], [TODAY, NOW, false]); assert.deepEqual([p("yesterday")!.from, p("yesterday")!.to, p("yesterday")!.over], [TODAY - DAY, TODAY - 1, true]);
  assert.equal(p("today", -300)!.from, Date.UTC(2026, 11, 28, 5), "midnight where the viewer is"); assert.deepEqual([p("2026-12-20..2026-12-22")!.days, p("2026-12-20..2026-12-22")!.to], [3, dayStart("2026-12-23", IST) - 1]);
  assert.equal(p("2026-12-20..2026-12-28")!.over, false); assert.equal(p("2026-12-28..2026-12-28")!.hourly, "day"); assert.equal(p("365")!.first, "2026-01-01"); assert.equal(p("7")!.first, "2026-12-22");
  for (const bad of ["", "8", "2026-12-29..2026-12-29", "2026-12-22..2026-12-20", "2026-02-30..2026-03-01", "2020-01-01..2020-01-02", "x..y", "2026-12-20", "2026-12-20..2026-12-21..2026-12-22"]) assert.equal(p(bad), undefined, bad);
  assert.equal(p("2026-01-01..2026-12-20", IST, false), undefined, "reading details go back about three months at a time"); assert.equal(readPeriod("7", 9000, IST, NOW, true), undefined);
});
test("today starts at midnight and is compared with yesterday up to the same time", async () => {
  const { db, DB } = d1(); add(db, TODAY - 3 * DAY); add(db, TODAY - DAY + HOUR); add(db, TODAY - DAY + 2 * HOUR); add(db, TODAY - HOUR); add(db, TODAY + 1000); add(db, TODAY + 5 * HOUR); add(db, TODAY + 5 * HOUR + 1); add(db, NOW - 1000);
  const t = await ask(DB, "today"); assert.deepEqual([t.totals.visits, t.previous.visits, t.unit, t.series.length, t.series[0]!.t, t.series[5]!.visits], [4, 2, "hour", 12, TODAY, 2]);
  const y = await ask(DB, "yesterday"); assert.deepEqual([y.totals.visits, y.previous.visits, y.series.length, y.over], [3, 0, 24, true]); while (await rollUp(DB, IDS, IST, NOW));
  const c = await ask(DB, "2026-12-26..2026-12-27"); assert.deepEqual([c.totals.visits, c.unit, c.series.map(x => x.visits), c.over], [3, "day", [0, 3], true], "today isn't in it"); assert.equal((await ask(DB, "2026-01-05..2026-12-27")).unit, "month");
  assert.equal((await insights(DB, IDS, dayStart("2026-12-25", IST), dayStart("2026-12-26", IST) - 1, IST)).ages.length, 0); assert.deepEqual(await games(DB, IDS, dayStart("2026-12-20", IST), dayStart("2026-12-21", IST), IST), []);
});
test("only stretches that were measured in full are compared, and the report says what it knows", async () => {
  const { db, DB } = d1(), began = TODAY - DAY + 13.5 * HOUR; ga(db, "2025-08-21", "2026-12-26", 100); add(db, began); add(db, began + HOUR); add(db, NOW - 1000);
  for (const p of ["1", "today", "yesterday"]) { const r = await ask(DB, p); assert.deepEqual([r.previous.visits, r.since, r.began, r.lastYear?.visits ?? null], [0, "2025-08-21", began, null], p); }
  const day = await ask(DB, "2026-12-26..2026-12-26"); assert.deepEqual([day.totals.visits, day.previous.visits, day.unit, day.lastYear!.visits], [100, 100, "day", 100], "a day from Google Analytics has no hours");
  assert.equal((await ask(DB, "365")).previous.visits, 0); assert.equal((await ask(DB, "30")).previous.visits, 2900 + Math.round(100 * (NOW - TODAY) / DAY)); assert.equal((await ask(DB, "2025-08-22..2025-08-25")).previous.visits, 0);
  const later = NOW + DAY; add(db, NOW + 1); assert.equal((await ask(DB, "today", IST, later)).previous.visits, 1, "a day later it is"); assert.equal((await ask(DB, "1", IST, later)).previous.visits > 0, true);
});
test("the first full day here is compared with the last one from Google Analytics", async () => {
  const { db, DB } = d1(); ga(db, "2026-12-01", "2026-12-27", 100); add(db, TODAY + 60_000); const r = await ask(DB, "today"); assert.equal(r.totals.visits, 1); assert.equal(r.previous.visits, Math.round(100 * (NOW - TODAY) / DAY));
});
test("a site without visits says so, however short the period", async () => { const { DB } = d1(); assert.equal((await ask(DB, "today")).began, null); });

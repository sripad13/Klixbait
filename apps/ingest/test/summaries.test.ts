// Reports read stored days. They must say what the visits themselves say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { bots } from "../src/bots.ts";
import { consume } from "../src/consume.ts";
import { dayStart } from "../src/day.ts";
import { daysReport, rollUp } from "../src/history.ts";
import { forgetImport } from "../src/import.ts";
import { onePage } from "../src/insights.ts";
import { games, insights } from "../src/reading.ts";
import { report } from "../src/report.ts";
import { stories } from "../src/stories.ts";
const SITE = "https://a.example", GAMES = "https://games.a.example", IDS = ["site_a", "site_g"], HOSTS = { site_a: "a.example", site_g: "games.a.example" }, IST = 330, HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2026, 11, 28, 12), FROM = dayStart("2026-12-22", IST);
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url); for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: async (l: ReturnType<typeof stmt>[]) => { const out = []; for (const s of l) out.push(await s.all()); return out; } } as never };
}
let n = 0;
const put = (db: DatabaseSync, table: string, row: Record<string, unknown>) => { const k = Object.keys(row); db.prepare(`INSERT INTO ${table} (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]); };
const add = (db: DatabaseSync, at: number, o: Record<string, unknown> = {}) => put(db, "events", { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s" + n, client_ts: at, received_at: at, url: "", path: "/", origin: SITE, user_agent: "", ...o });
const left = (db: DatabaseSync, at: number, o: Record<string, unknown>) => put(db, "leaves", { site_id: "site_a", path: "/", view_id: "v" + ++n, at, origin: SITE, device: "mobile", scroll: 50, seconds: 30, ...o });
/** A week with a bit of everything, the same every time. */
function week(db: DatabaseSync) {
  for (let d = 0; d < 9; d++) for (let i = 0; i < 6; i++) {
    const at = NOW - d * DAY - i * 20 * 60_000, path = "/p" + (i + d) % 4, props = JSON.stringify({ author: ["Asha", "Ravi"][i % 2], section: "Football", published: "2026-12-2" + (i + d) % 4, ...(i === 5 && { missing: true }) });
    add(db, at, { path, page_title: "T" + path, properties: props, source: i % 2 ? "Google" : null, source_kind: i % 2 ? "search" : null, country: "IN", referrer: i === 5 ? SITE + "/x" : null });
    left(db, at + 1000, { path, scroll: 30 + 10 * i, seconds: 10 * i, lcp: 1000, rage: i === 1 ? "[[1,2]]" : null, dead: i === 2 ? "[[1,2],[3,4]]" : null });
    add(db, at, { path: "/b", bot: ["auto", "network Amazon", "still"][i % 3], country: "US" });
    const s = "g" + d + (i >> 1), g = { site_id: "site_g", origin: GAMES, path: "/solo/", session_id: s }; add(db, at, g); add(db, at + 1, { ...g, event_type: "custom", event_name: i % 2 ? "game_end" : "game_start" });
  }
}
test("stored days and today together match the visits themselves", async () => {
  const { db, DB } = d1(); week(db); const ask = async () => ({ insights: await insights(DB, IDS, FROM, NOW, IST), games: await games(DB, IDS, FROM, NOW, IST), bots: await bots(DB, IDS, HOSTS, FROM, NOW, IST), page: ((p) => p && [p.views, p.visits, p.title])(await onePage(DB, { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS, "/p1", FROM, NOW, IST)) }), plain = (x: unknown) => JSON.parse(JSON.stringify(x));
  const before = await ask(); assert.ok(before.insights.pages.length === 4 && before.insights.stuck.length && before.insights.missing.length && before.insights.ages.length > 1 && before.bots.visits === 42 && before.games[0]!.starts === 20, JSON.stringify(before.games));
  while (await rollUp(DB, IDS, IST, NOW)); assert.ok(Number(db.prepare("SELECT count(*) AS n FROM reading").get()!.n) > 30);
  assert.deepEqual(plain(await ask()), plain(before));
  const r = await daysReport(DB, IDS, HOSTS, 7, IST, NOW), real = await report(DB, IDS, 7, IST, NOW); assert.deepEqual({ ...r.totals, seconds: Math.round(r.totals.seconds!) }, { ...real.totals, seconds: Math.round(real.totals.seconds!) }); assert.deepEqual(r.series, real.series);
  assert.deepEqual(plain(r.pages).map((p: { name: string; n: number; title: string }) => [p.name, p.n, p.title ?? null]), plain(real.pages).map((p: { name: string; n: number; title: string }) => [p.name, p.n, p.title ?? null]));
  // Proof that the stored days are what is read: without the old visits the answer stays.
  db.prepare("DELETE FROM events WHERE received_at < ?").run(dayStart("2026-12-28", IST)); db.prepare("DELETE FROM leaves WHERE at < ?").run(dayStart("2026-12-28", IST)); assert.deepEqual(plain(await ask()), plain(before));
});
test("someone who reads past midnight is one visit, on the day they came", async () => {
  const { db, DB } = d1(), midnight = dayStart("2026-12-27", IST), v = { session_id: "late", source: "Google", source_kind: "search" }; add(db, midnight - 60_000, v); add(db, midnight + 60_000, { ...v, path: "/b", source: null, source_kind: null });
  while (await rollUp(DB, IDS, IST, NOW)); const r = await daysReport(DB, IDS, HOSTS, 7, IST, NOW);
  assert.deepEqual([r.totals.visits, r.totals.views, r.sources.map(s => [s.name, s.n])], [1, 2, [["Google", 1]]]);
});
test("finished stories are kept, look the same afterwards, and outlive the removal of an import", async () => {
  const { db, DB } = d1(); for (let d = 1; d <= 7; d++) for (let i = 0; i < d + 3; i++) add(db, NOW - d * DAY + i * HOUR, { path: "/s" + d, page_title: "S" + d, properties: JSON.stringify({ published: "2026-12-" + (28 - d) }), source: "Google", source_kind: "search" });
  left(db, NOW - 3 * DAY + HOUR, { path: "/s3", scroll: 90 }); const before = await stories(DB, IDS, FROM, NOW, IST); assert.equal(before.length, 6, "the seventh started before the period"); assert.ok(before[0]!.usual);
  while (await rollUp(DB, IDS, IST, NOW)); assert.ok(Number(db.prepare("SELECT count(*) AS n FROM ga_stories WHERE own = 1").get()!.n) >= 5); assert.deepEqual(await stories(DB, IDS, FROM, NOW, IST), before);
  db.exec("INSERT INTO settings VALUES ('history:site_a', '{\"from\":\"2026-01-01\",\"to\":\"2026-01-02\"}')"); await forgetImport(DB, IDS); assert.deepEqual(await stories(DB, IDS, FROM, NOW, IST), before);
});
test("visits that don't fit in today's allowance wait for the next day", async () => {
  const wait = async (message: string) => { let delay = 0; await consume({ messages: [{ id: "m", body: { schemaVersion: 1, events: [{}] }, ack() { assert.fail(); }, retry: (o: { delaySeconds: number }) => { delay = o.delaySeconds; } }] } as never, { DB: { prepare: () => { throw new Error(message); } } as never }); return delay; };
  const left = (86_400_000 - Date.now() % 86_400_000) / 1000, delay = await wait("D1_ERROR: daily row limit exceeded"); assert.ok(delay >= left + 298 && delay <= left + 902); assert.equal(await wait("D1_ERROR: network connection lost"), 30);
});

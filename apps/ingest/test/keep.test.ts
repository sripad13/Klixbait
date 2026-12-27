// Heavy reports are kept for a while, so an open dashboard can't use up the day's database allowance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { forgetReads, keep, Resting } from "../src/keep.ts";
import { addDevice, removeDevice } from "../src/push.ts";
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url); for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  return { db, DB: { prepare: (s: string) => stmt(s) } as never };
}
async function withCache(run: () => Promise<void>) {
  const kept = new Map<string, string>(), g = globalThis as { caches?: unknown }, real = g.caches; g.caches = { default: { match: async (k: string) => kept.has(k) ? new Response(kept.get(k)) : undefined, put: async (k: string, r: Response) => { kept.set(k, await r.text()); } } };
  try { await run(); } finally { g.caches = real; }
}
/** Every query a report makes "reads" this many rows. */
const reading = (DB: { prepare(s: string): { bind(...a: unknown[]): { all(): Promise<object>; run(): Promise<object> } } }, rows: number) => ({ prepare: (s: string) => s === "REPORT" ? { bind() { return this; }, all: async () => ({ results: [], meta: { rows_read: rows } }) } : DB.prepare(s) }) as never;
const HOUR = 3_600_000, NOON = Date.UTC(2026, 11, 28, 12);
const asker = (DB: never, limit = 0) => { let n = 0; return (id: string, rows: number, o: object = {}) => keep(reading(DB, rows), { key: "report/30/330", ids: [id], from: 0, fresh: false, who: "", now: NOON, limit, ...o }, async db => { await db.prepare("REPORT").all(); return ++n; }); };
test("a report that reads a lot is kept, per site and period, until someone asks for a fresh one", () => withCache(async () => {
  const { db, DB } = d1(), ask = asker(DB), BIG = 50_000;
  assert.deepEqual([await ask("a", BIG), await ask("a", BIG)], [1, 1]); assert.equal(await ask("b", BIG), 2, "never someone else's"); assert.equal(await ask("a", BIG, { key: "report/7/330" }), 3); assert.equal(await ask("a", BIG, { fresh: true }), 4); assert.equal(await ask("a", BIG), 4, "the fresh one replaces it");
  assert.deepEqual([await ask("small", 500), await ask("small", 500)], [5, 6], "a small site is always up to date");
  db.exec("INSERT INTO settings VALUES ('history:a', '{}')"); assert.equal(await ask("a", BIG), 7, "an import shows at once");
}));
test("the dashboard rests before it can stop the counting, and each account has its own share", () => withCache(async () => {
  const { db, DB } = d1(), ask = asker(DB, 100_000);
  assert.equal(await ask("a", 60_000), 1); assert.equal(await ask("a", 60_000, { fresh: true }), 1, "past 55% the last copy is shown, even when a fresh one is asked for");
  await assert.rejects(ask("b", 60_000), Resting, "with no copy there is nothing to show"); assert.equal(await ask("c", 9_000, { who: "u1" }), 2, "an account isn't stopped by the owner"); await assert.rejects(ask("d", 1, { who: "u1" }), Resting);
  assert.equal(await ask("b", 60_000, { now: NOON + 13 * HOUR }), 3, "midnight UTC starts a new day"); await forgetReads(DB, NOON + 13 * HOUR); assert.deepEqual(db.prepare("SELECT key FROM settings").all().map(r => r.key), ["reads:2026-12-29:owner"]);
}));
test("only the account that owns a device can turn its alerts off", async () => {
  const { db, DB } = d1(), at = "https://fcm.googleapis.com/fcm/send/x", count = () => db.prepare("SELECT count(*) AS n FROM push").get()!.n; await addDevice(DB, at, 1, "one");
  await removeDevice(DB, at, "two"); await removeDevice(DB, at, ""); assert.equal(count(), 1); await removeDevice(DB, at, "one"); assert.equal(count(), 0);
});

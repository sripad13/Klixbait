// Heavy reports are kept for a while, so an open dashboard can't use up the day's database allowance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { keep } from "../src/keep.ts";
import { addDevice, removeDevice } from "../src/push.ts";
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url); for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  return { db, DB: { prepare: (s: string) => stmt(s) } as never };
}
const fill = (db: DatabaseSync, site: string, n: number) => db.prepare("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?) INSERT INTO events (site_id, event_id, schema_version, event_type, event_name, session_id, client_ts, received_at, url, path, origin, user_agent) SELECT ?, 'e' || i, 1, 'pageview', 'pageview', 's', 5, 5, '', '/', '', '' FROM c").run(n, site);
async function withCache(run: () => Promise<void>) {
  const kept = new Map<string, string>(), g = globalThis as { caches?: unknown }, real = g.caches; g.caches = { default: { match: async (k: string) => kept.has(k) ? new Response(kept.get(k)) : undefined, put: async (k: string, r: Response) => { kept.set(k, await r.text()); } } };
  try { await run(); } finally { g.caches = real; }
}
test("a busy site's report is kept, per site and period, until someone asks for a fresh one", () => withCache(async () => {
  const { db, DB } = d1(); fill(db, "a", 2000); fill(db, "b", 2000); fill(db, "small", 1999); let n = 0; const ask = (id: string, key = "report/30/330", fresh = false) => keep(DB, [id], key, 0, fresh, async () => ++n);
  assert.deepEqual([await ask("a"), await ask("a")], [1, 1]); assert.equal(await ask("b"), 2, "never someone else's"); assert.equal(await ask("a", "report/7/330"), 3); assert.equal(await ask("a", undefined, true), 4); assert.equal(await ask("a"), 4, "the fresh one replaces it");
  assert.deepEqual([await ask("small"), await ask("small")], [5, 6], "a small site is always up to date");
  db.exec("INSERT INTO settings VALUES ('history:a', '{}')"); assert.equal(await ask("a"), 7, "an import shows at once");
}));
test("only the account that owns a device can turn its alerts off", async () => {
  const { db, DB } = d1(), at = "https://fcm.googleapis.com/fcm/send/x", count = () => db.prepare("SELECT count(*) AS n FROM push").get()!.n; await addDevice(DB, at, 1, "one");
  await removeDevice(DB, at, "two"); await removeDevice(DB, at, ""); assert.equal(count(), 1); await removeDevice(DB, at, "one"); assert.equal(count(), 0);
});

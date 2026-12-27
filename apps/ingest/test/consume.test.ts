// Runs the queue consumer against real SQLite (node:sqlite) with the real migration,
// through a tiny stand-in for the D1 binding (prepare/bind/batch as a transaction).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { consume } from "../src/consume.ts";

const MIGRATION = ["0001_events.sql", "0002_context.sql", "0003_insights.sql", "0004_history.sql", "0005_signals.sql"].map(f => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8")).join("\n");

function fakeD1(failOn?: string) {
  const db = new DatabaseSync(":memory:");
  db.exec(MIGRATION);
  const d1 = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args }) }),
    batch: async (stmts: { sql: string; args: unknown[] }[]) => {
      db.exec("BEGIN");
      try {
        for (const s of stmts) {
          if (failOn && s.args[1] === failOn) throw new Error("simulated D1 failure");
          db.prepare(s.sql).run(...(s.args as never[]));
        }
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
  return { db, env: { DB: d1 as never } };
}

function message(body: unknown) {
  const m = { id: "m" + Math.random(), body, acked: false, retried: false,
    ack() { m.acked = true; }, retry() { m.retried = true; } };
  return m;
}
const ev = (id: string, over: Record<string, unknown> = {}) => ({
  v: 1, id, site: "site_abc123", type: "pageview", name: "pageview", session: "s1", ts: 1700000000000,
  url: "https://work.falsewinger.com/a", path: "/a", receivedAt: 1700000000500,
  origin: "https://work.falsewinger.com", ...over,
});
const run = (env: object, ...msgs: ReturnType<typeof message>[]) => consume({ messages: msgs } as never, env as never);
const count = (db: DatabaseSync) => (db.prepare("SELECT count(*) AS n FROM events").get() as { n: number }).n;

test("writes every event of a message and acks it", async () => {
  const { db, env } = fakeD1();
  const m = message({ schemaVersion: 1, events: [ev("event-0001"), ev("event-0002", { properties: { plan: "pro" } })] });
  await run(env, m);
  assert.equal(m.acked, true);
  assert.equal(count(db), 2);
  const row = db.prepare("SELECT properties, page_title FROM events WHERE event_id = 'event-0002'").get() as Record<string, unknown>;
  assert.deepEqual(JSON.parse(row.properties as string), { plan: "pro" });
  assert.equal(row.page_title, null);
});

test("a redelivered message does not create duplicates", async () => {
  const { db, env } = fakeD1();
  const body = { schemaVersion: 1, events: [ev("event-0001"), ev("event-0002")] };
  await run(env, message(body));
  const again = message(body);
  await run(env, again);
  assert.equal(again.acked, true);
  assert.equal(count(db), 2);
});

test("a failed write keeps nothing from that message and retries it", async () => {
  const { db, env } = fakeD1("event-0002");
  const bad = message({ schemaVersion: 1, events: [ev("event-0001"), ev("event-0002")] });
  const good = message({ schemaVersion: 1, events: [ev("event-0003")] });
  await run(env, bad, good);
  assert.equal(bad.retried, true);
  assert.equal(good.acked, true, "one bad message must not block the others");
  assert.equal(count(db), 1);
});

test("an unknown message shape is retried towards the dead-letter queue", async () => {
  const { env } = fakeD1();
  const m = message({ schemaVersion: 2, events: [] });
  await run(env, m);
  assert.equal(m.retried, true);
  assert.equal(m.acked, false);
});

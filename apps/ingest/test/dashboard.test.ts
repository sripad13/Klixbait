import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { context, sourceOf, isBot } from "../src/context.ts";
import { forgetPlaces, live, markOwn, report } from "../src/report.ts";

const SITE = "https://a.example", PASSWORD = "correct horse battery";
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_events.sql", "0002_context.sql", "0003_insights.sql", "0004_history.sql", "0005_signals.sql", "0006_accounts.sql", "0007_import.sql", "0008_summaries.sql", "0009_posts.sql"]) db.exec(readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    // D1 numbers its parameters (?1, ?2); node:sqlite takes the same as a plain list.
    all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }),
  });
  return { db, d1: { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never };
}
let n = 0;
function add(db: DatabaseSync, o: Record<string, unknown>) {
  const at = (o.received_at ?? o.client_ts) as number;
  const row: Record<string, unknown> = { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s1", client_ts: at, received_at: at, url: SITE + "/", path: "/", origin: SITE, user_agent: "", ...o };
  const k = Object.keys(row); db.prepare(`INSERT INTO events (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]);
}
const NOW = Date.UTC(2026, 11, 27, 12), HOUR = 3_600_000, DAY = 24 * HOUR;

test("report counts visits, views, time, sources and the previous period", async () => {
  const { db, d1: DB } = d1();
  add(db, { session_id: "s1", client_ts: NOW - 2 * HOUR, source: "Google", source_kind: "search", country: "IN", device: "mobile" });
  add(db, { session_id: "s1", client_ts: NOW - 2 * HOUR + 60_000, path: "/b", page_title: "Late winner", country: "IN", device: "mobile" });
  add(db, { session_id: "s1", client_ts: NOW - 2 * HOUR + 61_000, path: "/b", event_type: "custom", event_name: "signup" });
  add(db, { session_id: "s2", client_ts: NOW - 3 * DAY, country: "US" });
  add(db, { session_id: "old", client_ts: NOW - 9 * DAY });
  add(db, { session_id: "other", client_ts: NOW - HOUR, site_id: "site_b" });
  const r = await report(DB, ["site_a"], 7, 0, NOW);
  assert.deepEqual({ ...r.totals }, { visits: 2, views: 3, events: 1, bounces: 1, seconds: 61 });
  assert.equal(r.previous.visits, 1);
  assert.deepEqual(r.sources.map(s => [s.name, s.kind, s.n]), [["Direct", "direct", 1], ["Google", "search", 1]]);
  assert.deepEqual(r.entries.map(s => [s.name, s.n]), [["/", 2]]);
  assert.deepEqual(r.pages.map(s => [s.name, s.n, s.title]), [["/", 2, null], ["/b", 1, "Late winner"]]);
  assert.equal(r.series.length, 7);
  assert.deepEqual(r.series.map(s => s.visits), [0, 0, 0, 1, 0, 0, 1]);
});

test("days start at the viewer's midnight", async () => {
  const { db, d1: DB } = d1();
  add(db, { client_ts: Date.UTC(2026, 11, 26, 19) }); // 00:30 on the 27th in India
  assert.equal((await report(DB, ["site_a"], 7, 330, NOW)).series.at(-1)!.visits, 1);
  assert.equal((await report(DB, ["site_a"], 7, 0, NOW)).series.at(-1)!.visits, 0);
});

test("an empty site gives zeros, not an error", async () => {
  const r = await report(d1().d1, ["site_a"], 30, 0, NOW);
  assert.deepEqual({ ...r.totals }, { visits: 0, views: 0, events: 0, bounces: 0, seconds: null });
});

test("live groups pages per visitor and hides the session id", async () => {
  const { db, d1: DB } = d1();
  add(db, { session_id: "secret", client_ts: NOW - 120_000, source: "ChatGPT", source_kind: "ai", city: "Delhi", country: "IN", lat: 28.6, lng: 77.2 });
  add(db, { session_id: "secret", client_ts: NOW - 60_000, path: "/b", city: "Delhi", country: "IN", lat: 28.6, lng: 77.2 });
  add(db, { session_id: "gone", client_ts: NOW - 11 * 60_000 });
  const v = await live(DB, ["site_a"], NOW);
  assert.equal(v.length, 1); assert.equal(v[0]!.source, "ChatGPT");
  assert.deepEqual(v[0]!.trail.map(t => t.path), ["/", "/b"]);
  assert.equal(JSON.stringify(v).includes("secret"), false);
});

test("city-level location is forgotten after a day, country is kept", async () => {
  const { db, d1: DB } = d1();
  add(db, { event_id: "old", client_ts: NOW - 25 * HOUR, city: "Delhi", country: "IN", lat: 28.6, lng: 77.2, tz: "Asia/Kolkata" });
  add(db, { event_id: "new", client_ts: NOW - HOUR, city: "Pune", country: "IN" });
  await forgetPlaces(DB, ["site_a"], NOW);
  const row = (id: string) => ({ ...db.prepare("SELECT city, lat, tz, country FROM events WHERE event_id = ?").get(id) });
  assert.deepEqual(row("old"), { city: null, lat: null, tz: null, country: "IN" });
  assert.equal(row("new").city, "Pune");
});

test("a phone called Cubot is a phone", () => {
  assert.equal(isBot("Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36"), false); assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)"), true); assert.equal(isBot("bot"), true);
});
test("sources and devices are recognised", () => {
  const s = (ref?: string, q = "") => { const r = sourceOf(SITE + "/" + q, ref, SITE); return [r.source, r.kind]; };
  assert.deepEqual(s("https://www.google.co.in/"), ["Google", "search"]);
  assert.deepEqual(s("https://gemini.google.com/app"), ["Gemini", "ai"]);
  assert.deepEqual(s("https://netflix.com/"), ["netflix.com", "referral"]);
  assert.deepEqual(s("https://notgoogle.com/"), ["notgoogle.com", "referral"]);
  assert.deepEqual(s(SITE + "/x"), [undefined, undefined]);
  assert.deepEqual(s("https://google.com/", "?utm_source=chatgpt.com"), ["ChatGPT", "ai"]);
  assert.deepEqual(s(undefined, "?utm_source=newsletter"), ["newsletter", "campaign"]);
  assert.equal(context("x", { latitude: "28.6139", country: "XX" }).lat, 28.6);
  assert.equal(context("x", { country: "XX" }).country, undefined);
});

const call = (path: string, init: RequestInit = {}, env: object = {}) => worker.fetch(new Request("https://k.example" + path, init), { SITES: { site_a: SITE }, DASHBOARD_PASSWORD: PASSWORD, DB: d1().d1, ...env } as never);
const login = (password: unknown, env = {}) => call("/api/login", { method: "POST", body: JSON.stringify({ password }) }, env);

test("the API is closed without a password set, a login or a genuine cookie", async () => {
  assert.equal((await call("/api/me", {}, { DASHBOARD_PASSWORD: undefined })).status, 503);
  assert.equal((await login("short", { DASHBOARD_PASSWORD: "short" })).status, 503);
  assert.equal((await login("wrong")).status, 401); assert.equal((await login(undefined)).status, 401);
  for (const p of ["/api/me", "/api/live?site=site_a", "/api/report?site=site_a&days=7"]) assert.equal((await call(p)).status, 401, p);
  const ok = await login(PASSWORD); assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie")!.split(";")[0]!;
  assert.match(ok.headers.get("set-cookie")!, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await call("/api/me", { headers: { cookie } })).status, 200);
  assert.equal((await call("/api/report?site=site_a&days=7", { headers: { cookie } })).status, 200);
  assert.equal((await call("/api/report?site=nope&days=7", { headers: { cookie } })).status, 404);
  assert.equal((await call("/api/report?site=site_a&days=9999", { headers: { cookie } })).status, 400);
  const later = cookie.replace(/=(\d+)/, (_, t) => "=" + (Number(t) + 1));
  assert.equal((await call("/api/me", { headers: { cookie: later } })).status, 401, "changed expiry");
  assert.equal((await call("/api/me", { headers: { cookie } }, { DASHBOARD_PASSWORD: "a different password" })).status, 401);
});

test("too many sign-in attempts are refused", async () => {
  assert.equal((await login(PASSWORD, { LOGIN_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
});

test("a site's parts are reported inside it, with their address on each page", async () => {
  const { db, d1: DB } = d1(); const GAMES = "https://games.a.example";
  add(db, { session_id: "m", client_ts: NOW - 60_000 });
  add(db, { session_id: "g", client_ts: NOW - 50_000, site_id: "site_g", origin: GAMES });
  add(db, { session_id: "x", client_ts: NOW - 40_000, site_id: "site_b", origin: "https://b.example" });
  const env = { DB, SITES: { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" }, site_b: "https://b.example" } };
  const cookie = (await login(PASSWORD)).headers.get("set-cookie")!.split(";")[0]!;
  const list = await (await call("/api/me", { headers: { cookie } }, env)).json() as { sites: { id: string }[] };
  assert.deepEqual(list.sites.map(s => s.id), ["site_a", "site_b"]);
  const r = await report(DB, ["site_a", "site_g"], 7, 0, NOW);
  assert.equal(r.totals.visits, 2);
  assert.deepEqual(r.pages.map(p => p.name).sort(), ["/", "games.a.example/"]);
  assert.deepEqual(r.entries.map(p => p.name).sort(), ["/", "games.a.example/"]);
  assert.deepEqual(r.sites.map(p => [p.name, p.n]), [["a.example", 1], ["games.a.example", 1]]);
  assert.deepEqual((await live(DB, ["site_a", "site_g"], NOW)).map(v => v.trail[0]!.path), ["games.a.example/", "/"]);
});
test("links from the owner's own addresses are not an outside source", () => {
  const kinds = (names: string[]) => markOwn(names.map(name => ({ name, kind: "referral" })), "a.example").map(s => s.kind);
  assert.deepEqual(kinds(["a.example", "old.a.example", "nota.example", "a.example.evil.com"]), ["own", "own", "referral", "referral"]); assert.equal(markOwn([{ name: "a.example", kind: "campaign" }], "a.example")[0]!.kind, "campaign");
});

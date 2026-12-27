// History from Google Analytics: fills the days before Kliqbaits, and only those.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { hourAt, importMonth, importStories, published, withImport } from "../src/import.ts";
import { daysReport } from "../src/history.ts";
import { report } from "../src/report.ts";
const yearReport = (db: D1Database, ids: string[], hosts: Record<string, string>, offset: number, now: number) => daysReport(db, ids, hosts, 365, offset, now);
import { stories } from "../src/stories.ts";

const SITE = "https://a.example", GAMES = "https://games.a.example", SITES = { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS = ["site_a", "site_g"], HOSTS = { site_a: "a.example", site_g: "games.a.example" }, PASSWORD = "correct horse battery", IST = 330;
const HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2026, 11, 27, 12);
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never };
}
let n = 0;
function add(db: DatabaseSync, o: Record<string, unknown>) { const at = (o.at ?? NOW - HOUR) as number, row: Record<string, unknown> = { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s" + n, client_ts: at, received_at: at, url: "", path: "/", origin: SITE, user_agent: "", ...o }; delete row.at; const k = Object.keys(row); db.prepare(`INSERT INTO events (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]); }
const row = (dims: string[], ...m: number[]) => ({ dimensionValues: dims.map(value => ({ value })), metricValues: m.map(v => ({ value: String(v) })) });
type Ask = { dimensions: { name: string }[]; dateRanges: { startDate: string; endDate: string }[]; dimensionFilter: { filter?: { inListFilter: { values: string[] } } } };
async function google<T>(answer: (a: Ask) => unknown[], run: () => Promise<T>, other: (u: string) => Response = () => new Response("", { status: 404 })): Promise<T> {
  const real = globalThis.fetch; globalThis.fetch = (async (u: string, i?: RequestInit) => { const url = String(u), q = i?.body && typeof i.body === "string" ? JSON.parse(i.body) : null;
    return url.endsWith(":batchRunReports") ? Response.json({ reports: q.requests.map((a: Ask) => ({ rows: answer(a) })) }) : url.endsWith(":runReport") ? Response.json({ rows: answer(q) }) : other(url); }) as never;
  try { return await run(); } finally { globalThis.fetch = real; }
}
const dims = (a: Ask) => a.dimensions.map(d => d.name).join();
const december = (a: Ask) => { const only = (r: ReturnType<typeof row>[]) => r.filter(x => { const d = x.dimensionValues[0]!.value; return !/^\d{8}$/.test(d) || (d >= a.dateRanges[0]!.startDate.replaceAll("-", "") && d <= a.dateRanges[0]!.endDate.replaceAll("-", "")); });
  return only(({ date: [row(["20261225"], 10, 25), row(["20261226"], 20, 50), row(["20261227"], 999, 999)], "date,pagePath": [row(["20261226", "/a/"], 12, 30), row(["20261226", "(not set)"], 9, 9), row(["20261225", "/a/"], 5, 8)],
    "date,sessionSource,sessionMedium": [row(["20261226", "google", "organic"], 8, 0), row(["20261226", "www.google.com", "referral"], 2, 0), row(["20261226", "(direct)", "(none)"], 5, 0), row(["20261226", "(not set)", "(not set)"], 3, 0), row(["20261226", "newsletter", "email"], 2, 0), row(["20261226", "old.a.example", "referral"], 1, 0)],
    "date,countryId": [row(["20261226", "IN"], 15, 0), row(["20261226", "(not set)"], 5, 0)], "date,deviceCategory": [row(["20261226", "mobile"], 14, 0), row(["20261226", "smart tv"], 1, 0)], "date,browser": [row(["20261226", "Safari (in-app)"], 4, 0), row(["20261226", "Safari"], 6, 0), row(["20261226", "Strange One"], 2, 0)] } as Record<string, ReturnType<typeof row>[]>)[dims(a)] ?? []); };

test("imported days stop where Kliqbaits' own begin, and a second import changes nothing", async () => {
  const { db, DB } = d1(), env = { DB }; add(db, { path: "/a/", country: "IN", device: "mobile", browser: "Safari", source: "Google", source_kind: "search" }); add(db, { path: "/a/", bot: "auto" });
  const go = () => google(december, () => importMonth(env, "t", "site_a", SITE, "properties/1", "2026-12", IST, NOW)); assert.equal(await go(), 30, "the 27th is Kliqbaits' own"); const once = db.prepare("SELECT * FROM daily ORDER BY day, dim, name").all(); await go(); assert.deepEqual(db.prepare("SELECT * FROM daily ORDER BY day, dim, name").all(), once);
  const r = await withImport(DB, IDS, await daysReport(DB, IDS, HOSTS, 7, IST, NOW), 7, IST);
  assert.deepEqual([r.totals.visits, r.totals.views, r.totals.own, r.imported], [31, 76, 1, "2026-12-26"]); assert.deepEqual(r.series.slice(-3).map(p => p.visits), [10, 20, 1]);
  assert.deepEqual(r.sources.map(s => [s.name, s.kind, s.n]), [["Google", "search", 11], ["Direct", "direct", 5], ["newsletter", "campaign", 2], ["old.a.example", "referral", 1]]);
  assert.deepEqual(r.pages.map(p => [p.name, p.n, p.visits]), [["/a/", 39, 18]]); assert.deepEqual(r.countries.map(c => [c.name, c.n]), [["IN", 16]]); assert.deepEqual(r.devices.map(c => [c.name, c.n]), [["mobile", 15]]); assert.deepEqual(r.browsers.map(c => [c.name, c.n]), [["Safari", 11], ["Other", 2]]);
  db.prepare("INSERT INTO settings (key, value) VALUES ('history:site_g', '{\"from\":\"2026-12-20\",\"to\":\"2026-12-27\"}')").run(); assert.equal((await withImport(DB, IDS, await daysReport(DB, IDS, HOSTS, 7, IST, NOW), 7, IST)).imported, "2026-12-26");
  const day = await report(DB, IDS, 1, IST, NOW); assert.equal(await withImport(DB, IDS, day, 1, IST), day, "hours have no imported part");
  const y = await yearReport(DB, IDS, HOSTS, IST, NOW); assert.deepEqual([y.totals.visits, y.totals.own, y.totals.bounces], [31, 1, 1]); assert.equal(y.series[11]!.visits, 31);
});
test("the period before is as long as this one, though today isn't over", async () => {
  const { db, DB } = d1(); add(db, {}); db.exec("INSERT INTO settings VALUES ('history:site_a', '{\"from\":\"2026-12-01\",\"to\":\"2026-12-26\"}')");
  for (let d = 1; d <= 26; d++) db.exec(`INSERT INTO daily (site_id, dim, day, name, kind, visits, views, bounces, seconds, timed) VALUES ('site_a', 'total', '2026-12-${String(d).padStart(2, "0")}', '', 'ga', 100, 200, 0, 0, 0)`);
  // 17:30 in India: 73% of the day.
  assert.equal((await withImport(DB, IDS, await daysReport(DB, IDS, HOSTS, 7, IST, NOW), 7, IST)).previous.visits, 673);
});
test("days Kliqbaits counted stay its own after their raw visits are gone", async () => {
  const { db, DB } = d1(); add(db, {}); db.exec("INSERT INTO daily (site_id, dim, day, name, kind, visits, views, bounces, seconds, timed) VALUES ('site_a', 'total', '2026-12-26', '', '', 7, 9, 1, 0, 0)");
  await google(december, () => importMonth({ DB }, "t", "site_a", SITE, "properties/1", "2026-12", IST, NOW)); assert.deepEqual(db.prepare("SELECT day, visits FROM daily WHERE dim = 'total' ORDER BY day").all().map(r => [r.day, r.visits]), [["2026-12-25", 10], ["2026-12-26", 7]]);
});
test("older months keep one list each, days keep their totals, and last year compares", async () => {
  const { db, DB } = d1(), env = { DB }; add(db, {});
  await google(a => { assert.deepEqual(a.dimensionFilter.filter!.inListFilter.values, ["a.example", "www.a.example"]); return ({ date: [row(["20251201"], 40, 90), row(["20251226"], 60, 100)], pagePath: [row(["/old/"], 70, 120)] } as Record<string, unknown[]>)[dims(a)] ?? []; }, () => importMonth(env, "t", "site_a", SITE, "properties/1", "2025-12", IST, NOW));
  assert.deepEqual(db.prepare("SELECT day, dim, name, views FROM daily ORDER BY day, dim").all().map(r => ({ ...r })), [{ day: "2025-12-01", dim: "page", name: "/old/", views: 120 }, { day: "2025-12-01", dim: "total", name: "", views: 90 }, { day: "2025-12-26", dim: "total", name: "", views: 100 }]);
  const y = await yearReport(DB, IDS, HOSTS, IST, NOW); assert.equal(y.previous.visits, 100); assert.equal(y.previous.own, 0); assert.equal((await withImport(DB, IDS, y, 365, IST)).previous.visits, 0, "a year Google only partly covers isn't compared");
});
test("a story's first hour is read on the property's clock", () => {
  assert.equal(hourAt("2026120114", "Asia/Kolkata"), Date.UTC(2026, 11, 1, 8, 30)); assert.equal(hourAt("2026070109", "America/New_York"), Date.UTC(2026, 6, 1, 13)); assert.equal(hourAt("2026120109", "America/New_York"), Date.UTC(2026, 11, 1, 14)); assert.equal(hourAt("2026120100", "UTC"), Date.UTC(2026, 11, 1));
});
test("the publish date and title come from the page itself", () => {
  assert.deepEqual(published(`<meta property="og:title" content="Fans &amp; Fofana&#8217;s day"/><meta property="article:published_time" content="2026-12-01T14:37:03+05:30" />`), { day: "2026-12-01", title: "Fans & Fofana’s day" });
  assert.deepEqual(published(`<title>Plain</title><script>{"datePublished":"2026-11-02"}</script>`), { day: "2026-11-02", title: "Plain" }); assert.deepEqual(published("<p>nothing</p>"), { day: undefined, title: undefined });
});
test("only new pages with a matching publish date become past stories, and they set what is usual", async () => {
  const { db, DB } = d1(), env = { DB }; add(db, {}); const paths = [1, 2, 3, 4, 5].map(i => `/story-${i}/`), first = (i: number) => `2026120${i}`;
  const answer = (a: Ask) => dims(a) === "pagePath,date" ? [...paths.map((p, i) => row([p, first(i + 1)], 30)), row(["/about/", "20261203"], 500), row(["/evergreen/", "20261101"], 5), row(["/evergreen/", "20260901"], 5), row(["/late/", "20261226"], 9)] : [...paths.flatMap((p, i) => [row([p, first(i + 1) + "10"], 10 * (i + 1)), row([p, first(i + 1) + "12"], 5)]), row(["/late/", "2026122610"], 9)];
  const asked: string[] = [], page = (u: string) => { asked.push(u); const p = new URL(u).pathname, i = paths.indexOf(p); return u.includes("analyticsadmin") ? Response.json({ timeZone: "Asia/Kolkata" }) : new Response(p === "/about/" ? `<meta property="article:published_time" content="2020-01-01">` : `<title>T${i + 1}</title><meta property="article:published_time" content="2026-12-${p === "/late/" ? 26 : "0" + (i + 1)}T10:00:00+05:30">`); };
  assert.equal(await google(answer, () => importStories(env, "t", "site_a", SITE, "properties/1", 0, IST, NOW), page), 0);
  assert.ok(!asked.some(u => u.includes("evergreen")), "a page with older readers isn't new"); assert.deepEqual(db.prepare("SELECT path, title FROM ga_stories ORDER BY path").all().map(r => [r.path, r.title]), paths.map((p, i) => [p, "T" + (i + 1)]));
  add(db, { path: "/new/", properties: JSON.stringify({ published: "2026-12-27" }), at: NOW - 1.5 * HOUR });
  const s = (await stories(DB, IDS, NOW - 7 * DAY, NOW, IST)); assert.deepEqual(s.map(x => x.name), ["/new/"], "older ones only show in their own period"); assert.equal(s[0]!.usual, 30, "the middle story had 30 after one hour and 30 after two"); assert.equal((await stories(DB, IDS, NOW - 30 * DAY, NOW, IST)).length, 6);
});
test("the import belongs to the account that connected it, step by step", async () => {
  const { db, DB } = d1(), env = { SITES, DB, DASHBOARD_PASSWORD: PASSWORD, GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "s", TIME_OFFSET: IST } as never, H = "https://k.example";
  const call = async (path: string, cookie = "", method = "GET", body?: unknown) => { const r = await worker.fetch(new Request(H + path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env); return { status: r.status, body: await r.clone().json().catch(() => null) as never as Record<string, unknown>, to: r.headers.get("location"), cookies: r.headers.getSetCookie().map(c => c.split(";")[0]!) }; };
  const owner = (await call("/api/login", "", "POST", { password: PASSWORD })).cookies[0]!, a = (await call("/api/signup", "", "POST", { email: "a@x.com", key: "ab".repeat(32) })).cookies[0]!, A = (await call("/api/site", a, "POST", { address: "first.com" })).body.id as string, q = "/api/history?site=";
  assert.equal((await call(q + "site_a")).status, 401); assert.equal((await call(q + "site_a", a)).status, 404); assert.equal((await call(q + "site_a", owner)).body.state, "connect");
  const s = await call("/api/google/start?for=history", owner), to = new URL(s.to!); assert.equal(to.searchParams.get("scope"), "https://www.googleapis.com/auth/analytics.readonly");
  const other = (u: string) => u.includes("/token") ? Response.json({ access_token: "t", refresh_token: "r" }) : u.includes("accountSummaries") ? Response.json({ accountSummaries: [{ propertySummaries: [{ property: "properties/1", displayName: "Main" }, { property: "properties/2", displayName: "Games" }] }] }) : new Response("", { status: 404 });
  const hosts = (a: Ask) => dims(a) === "hostName" ? [row(["www.a.example"], 70), row(["games.a.example"], 3)] : december(a), step = (c: string, site: string, b: object) => google(hosts, () => call(q + site, c, "POST", b), other);
  assert.equal((await google(hosts, () => call(`/api/google/callback?code=c&state=${to.searchParams.get("state")}`, s.cookies[0]!), other)).to, H + "/#history");
  const ready = (await google(hosts, () => call(q + "site_a", owner), other)).body; assert.equal(ready.state, "ready"); assert.deepEqual((ready.found as { site: string; visits: number }[]).map(f => [f.site, f.visits]), [["site_a", 70], ["site_g", 3]]); assert.equal((ready.months as string[]).length, 25);
  assert.equal((await call(q + A, a)).body.state, "connect", "someone else's connection isn't theirs"); assert.equal((await step(a, A, { step: "month", of: A, property: "properties/1", month: "2026-12" })).status, 409);
  for (const b of [{ step: "month", of: A, property: "properties/1", month: "2026-12" }, { step: "month", of: "site_a", property: "properties/1/../2", month: "2026-12" }, { step: "month", of: "site_a", property: "properties/1", month: "2026-13" }, { step: "stories", of: "site_a", property: "properties/1", part: 9 }, {}]) assert.equal((await step(owner, "site_a", b)).status, 400);
  assert.equal((await step(owner, "site_a", { step: "month", of: "site_a", property: "properties/1", month: "2026-12" })).status, 200);
  await step(owner, "site_a", { step: "finish" }); assert.equal(db.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'ga:%'").get()!.n, 0); const after = (await call(q + "site_a", owner)).body; assert.equal(after.state, "connect"); assert.ok(after.done);
  await call(q + "site_a", owner, "DELETE"); assert.equal(db.prepare("SELECT count(*) AS n FROM daily").get()!.n, 0); assert.equal((await call(q + "site_a", owner)).body.done, undefined);
});

// Suspected bots, new stories, phone alerts and Google search words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { bots, network, settle, verdict } from "../src/bots.ts";
import { lock, propertyFor, searchWords, unlock } from "../src/google.ts";
import { goodEndpoint, pushKeys, token, wake } from "../src/push.ts";
import { live, report } from "../src/report.ts";
import { stories } from "../src/stories.ts";

const SITE = "https://a.example", GAMES = "https://games.a.example", SITES = { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS = ["site_a", "site_g"], PASSWORD = "correct horse battery";
const NOW = Date.UTC(2026, 11, 27, 12), HOUR = 3_600_000, DAY = 24 * HOUR;
function d1() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }),
  });
  return { db, DB: { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never };
}
let n = 0;
function add(db: DatabaseSync, o: Record<string, unknown>) {
  const at = (o.at ?? NOW - HOUR) as number, row: Record<string, unknown> = { site_id: "site_a", event_id: "e" + ++n, schema_version: 1, event_type: "pageview", event_name: "pageview", session_id: "s" + n, client_ts: at, received_at: at, url: "", path: "/", origin: SITE, user_agent: "", ...o };
  delete row.at; const k = Object.keys(row); db.prepare(`INSERT INTO events (${k}) VALUES (${k.map(() => "?")})`).run(...k.map(x => row[x]) as never[]);
}
const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36";
const event = (o = {}) => ({ v: 1, id: "event-" + String(++n).padStart(4, "0"), site: "site_a", type: "pageview", name: "pageview", session: "s" + n, ts: 1, url: SITE + "/a", path: "/a", ...o });
const send = (body: unknown, DB: unknown, owner = "Reliance Jio", origin = SITE) => { const r = new Request("https://k.example/v1/collect", { method: "POST", headers: { origin, "content-type": "text/plain", "user-agent": UA }, body: JSON.stringify(body) }); Object.defineProperty(r, "cf", { value: { asOrganization: owner, country: "IN" } }); return worker.fetch(r, { SITES, DB } as never); };
const bot = (db: DatabaseSync, id: string) => db.prepare("SELECT bot FROM events WHERE event_id = ?").get(id)!.bot;
async function mocked<T>(reply: (url: string, init?: RequestInit) => Response, run: () => Promise<T>): Promise<T> { const real = globalThis.fetch; globalThis.fetch = (async (u: string, i?: RequestInit) => reply(String(u), i)) as never; try { return await run(); } finally { globalThis.fetch = real; } }

test("a verdict needs a reason, and old trackers get none", () => {
  assert.equal(verdict(undefined, "Amazon.com, Inc."), undefined); assert.equal(verdict("input", "Amazon.com, Inc."), undefined); assert.equal(verdict("stay", "Reliance Jio"), undefined);
  assert.equal(verdict("stay", "Amazon.com, Inc."), "network Amazon"); assert.equal(verdict("quiet", "Hetzner Online GmbH"), "network Hetzner"); assert.equal(verdict("quiet", "Reliance Jio"), "quiet"); assert.equal(verdict("auto", "Reliance Jio"), "auto");
  for (const people of ["Reliance Jio Infocomm Limited", "Bharti Airtel", "Comcast Cable", "Cloudflare, Inc.", "Akamai Technologies", "Google Fiber Inc.", "British Telecommunications PLC"]) assert.equal(network(people), undefined, people);
});
test("a sign of life clears a visit; only a touch clears one from a server company", async () => {
  const { db, DB } = d1(), a = event({ by: "quiet" }), b = event({ by: "quiet" }), c = event({ by: "auto" });
  await send({ events: [a] }, DB); await send({ events: [b, c] }, DB, "Amazon.com, Inc.");
  assert.deepEqual([a, b, c].map(e => bot(db, e.id)), ["quiet", "network Amazon", "auto"]);
  assert.equal((await send({ alive: { site: "site_a", ids: [a.id, b.id, c.id], input: false } }, DB)).status, 202);
  assert.deepEqual([a, b, c].map(e => bot(db, e.id)), [null, "network Amazon", "auto"]);
  await send({ alive: { site: "site_a", ids: [a.id, b.id, c.id], input: true } }, DB);
  assert.deepEqual([a, b, c].map(e => bot(db, e.id)), [null, null, "auto"]);
  assert.equal((await send({ alive: { site: "site_a", ids: [a.id], input: true } }, DB, "x", GAMES)).status, 400);
  assert.equal((await send({ alive: { site: "site_a", ids: ["' OR 1"], input: true } }, DB)).status, 400);
  assert.equal((await send({ events: [event({ by: "robot" })] }, DB)).status, 400); assert.equal((await send({ events: [event({ back: 1.5 })] }, DB)).status, 400);
});
test("suspected bots are left out of the numbers and listed on their own", async () => {
  const { db, DB } = d1();
  add(db, { path: "/a", country: "IN" }); add(db, { path: "/a", bot: "quiet" }); add(db, { path: "/a", bot: "quiet", at: NOW - 60_000 });
  add(db, { path: "/b", bot: "auto", country: "US" }); add(db, { path: "/b", bot: "network Amazon", country: "US" }); add(db, { path: "/", site_id: "site_g", origin: GAMES, bot: "network OVH", at: NOW - 60_000 });
  await settle(DB, IDS, NOW);
  const r = await report(DB, IDS, 7, 0, NOW), b = await bots(DB, IDS, { site_a: "a.example", site_g: "games.a.example" }, NOW - 7 * DAY, NOW);
  assert.equal(r.totals.visits, 1); assert.deepEqual(r.pages.map(p => [p.name, p.n]), [["/a", 1]]); assert.equal((await live(DB, IDS, NOW)).length, 0, "an undecided visit waits for a sign of life");
  db.exec("UPDATE events SET bot = NULL WHERE bot = 'quiet'"); assert.equal((await live(DB, IDS, NOW)).length, 1);
  assert.deepEqual([b.visits, b.people], [4, 1]); assert.deepEqual(b.kinds.map(k => [k.name, k.n]), [["network", 2], ["auto", 1], ["still", 1]]);
  assert.deepEqual(b.networks.map(k => k.name), ["Amazon", "OVH"]); assert.deepEqual(b.pages.map(k => [k.name, k.n]), [["/b", 2], ["/a", 1], ["games.a.example/", 1]]); assert.deepEqual(b.countries.map(k => [k.name, k.n]), [["US", 2]]);
});
test("returning readers are grouped by the days since their last visit", async () => {
  const { db, DB } = d1(), first = event({ by: "input", back: -1 });
  await send({ events: [first] }, DB); assert.equal(db.prepare("SELECT back FROM events").get()!.back, -1); db.exec("DELETE FROM events");
  for (const back of [-1, -1, 0, 1, 5, 7, 8, 30, 31, null]) add(db, { back });
  add(db, { session_id: "two", back: 1, at: NOW - 2 * HOUR }); add(db, { session_id: "two", back: null });
  assert.deepEqual(Object.fromEntries((await report(DB, IDS, 7, 0, NOW)).readers.map(r => [r.name, r.n])), { new: 2, same: 1, next: 2, week: 2, month: 2, longer: 1 });
});

test("a new story is compared with the others at the same age", async () => {
  const { db, DB } = d1(), story = (path: string, start: number, hours: number[]) => hours.forEach((c, h) => { for (let i = 0; i < c; i++) add(db, { path, page_title: path, properties: JSON.stringify({ published: new Date(start).toISOString().slice(0, 10) }), at: start + h * HOUR + i * 1000, source: "Google", source_kind: "search" }); });
  for (let i = 1; i <= 5; i++) story("/old" + i, NOW - i * 3 * DAY, [2 * i, 2]);
  assert.equal((await stories(DB, IDS, NOW - 30 * DAY, NOW, 0))[0]!.usual, null, "four others are too few");
  story("/new", NOW - 1.5 * HOUR, [12, 3]);
  add(db, { path: "/archive", properties: JSON.stringify({ published: "2020-01-01" }) }); add(db, { path: "/plain" });
  db.prepare("INSERT INTO leaves (site_id, path, view_id, at, origin, device, scroll, seconds) VALUES ('site_a', '/new', 'v1', ?, ?, 'mobile', 80, 40)").run(NOW - HOUR, SITE);
  const all = await stories(DB, IDS, NOW - 30 * DAY, NOW, 0), s = all[0]!;
  assert.deepEqual(all.map(x => x.name), ["/new", "/old1", "/old2", "/old3", "/old4", "/old5"]);
  assert.equal(s.views, 15); assert.equal(s.age, 1.5); assert.deepEqual(s.curve, [0, 12]); assert.equal(s.usual, 7, "6 after one hour, 8 after two: 7 in between");
  assert.equal(s.source, "Google"); assert.equal(s.most, 1); assert.equal(s.usualCurve!.length, 25); assert.equal(all[1]!.curve.length, 25);
  assert.equal((await stories(DB, IDS, NOW - 2 * DAY, NOW, 0)).length, 1, "the period picks which are listed, not what is usual");
});

test("phone alerts: one key for good, a genuine signature, and gone devices forgotten", async () => {
  const { db, DB } = d1(), keys = await pushKeys(DB); assert.deepEqual(await pushKeys(DB), keys);
  const raw = (s: string) => Uint8Array.from(Buffer.from(s, "base64url")), t = await token(keys, "https://fcm.googleapis.com", NOW), [h, p, s] = t.split(".") as [string, string, string];
  const pub = await crypto.subtle.importKey("raw", raw(keys.public), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, raw(s), new TextEncoder().encode(h + "." + p))); assert.equal(raw(keys.public).length, 65);
  assert.equal(JSON.parse(Buffer.from(p, "base64url").toString()).aud, "https://fcm.googleapis.com");
  for (const good of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://updates.push.services.mozilla.com/wpush/v2/x"]) assert.ok(goodEndpoint(good), good);
  for (const bad of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://localhost/x", 5]) assert.ok(!goodEndpoint(bad), String(bad));
  db.exec("INSERT INTO push (endpoint, created) VALUES ('https://web.push.apple.com/a', 1), ('https://web.push.apple.com/gone', 1)");
  assert.equal(await mocked(u => new Response(null, { status: u.endsWith("gone") ? 410 : 201 }), () => wake(DB, NOW)), 1);
  assert.deepEqual(db.prepare("SELECT endpoint FROM push").all().map(r => r.endpoint), ["https://web.push.apple.com/a"]);
});

const call = async (DB: unknown, path: string, init: RequestInit = {}, more = {}) => worker.fetch(new Request("https://k.example" + path, init), { SITES, DB, DASHBOARD_PASSWORD: PASSWORD, ...more } as never);
test("the new reports and phone alerts need a login", async () => {
  const { DB } = d1(), days = "?site=site_a&days=7", open = ["/api/bots" + days, "/api/stories" + days, "/api/search" + days, "/api/push", "/api/push/latest", "/api/google/start"];
  for (const p of open) assert.equal((await call(DB, p)).status, 401, p); assert.equal((await call(DB, "/api/push", { method: "POST", body: "{}" })).status, 401);
  const cookie = (await call(DB, "/api/login", { method: "POST", body: JSON.stringify({ password: PASSWORD }) })).headers.get("set-cookie")!.split(";")[0]!, headers = { cookie };
  for (const p of open.slice(0, 5)) assert.equal((await call(DB, p, { headers })).status, 200, p);
  assert.equal((await call(DB, "/api/push", { method: "POST", headers, body: JSON.stringify({ endpoint: "https://evil.example/x" }) })).status, 400);
  assert.equal(await mocked(() => new Response(null, { status: 201 }), async () => (await call(DB, "/api/push", { method: "POST", headers, body: JSON.stringify({ endpoint: "https://web.push.apple.com/a" }) })).status), 200);
});

test("Google sign-in: only with our own state, and the token is locked with the password", async () => {
  const { db, DB } = d1(), g = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec" };
  const cookie = (await call(DB, "/api/login", { method: "POST", body: JSON.stringify({ password: PASSWORD }) })).headers.get("set-cookie")!.split(";")[0]!;
  const started = await call(DB, "/api/google/start", { headers: { cookie } }, g), flow = started.headers.get("set-cookie")!.split(";")[0]!, to = new URL(started.headers.get("location")!), state = to.searchParams.get("state")!;
  assert.equal(to.host, "accounts.google.com"); assert.equal(to.searchParams.get("redirect_uri"), "https://k.example/api/google/callback");
  const back = (s: string, c = flow) => mocked(() => Response.json({ access_token: "a", refresh_token: "keep-me" }), () => call(DB, `/api/google/callback?code=c&state=${s}`, { headers: { cookie: c } }, g));
  await back(state.replace(/\d/, d => String((Number(d) + 1) % 10))); await back("1.search." + state.split(".")[2]); await back(state, ""); await back(state, "__Host-kliqbaits-flow=another-browser"); assert.equal(db.prepare("SELECT count(*) AS n FROM settings").get()!.n, 0);
  assert.equal((await back(state)).headers.get("location"), "https://k.example/#search");
  const box = db.prepare("SELECT value FROM settings WHERE key = 'google'").get()!.value as string; assert.ok(!box.includes("keep-me"));
  assert.equal(await unlock(PASSWORD, box), "keep-me"); assert.equal(await unlock("another password", box), undefined);
});
test("search words: the right property, only measured addresses, and each state named", async () => {
  assert.equal(propertyFor("games.a.example", ["sc-domain:a.example"]), "sc-domain:a.example"); assert.equal(propertyFor("a.example", ["https://a.example/"]), "https://a.example/"); assert.equal(propertyFor("a.example", ["sc-domain:example", "https://b.example/"]), undefined);
  const { db, DB } = d1(), env = { DB, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec" }, hosts = ["a.example", "games.a.example"], asked: { startDate: string; endDate: string; type?: string; dimensions?: string[]; dimensionFilterGroups: { filters: { expression: string }[] }[] }[] = [];
  assert.deepEqual(await searchWords({ DB }, PASSWORD, hosts, 7, NOW), { state: "setup" }); assert.deepEqual(await searchWords(env, PASSWORD, hosts, 7, NOW), { state: "connect" });
  db.prepare("INSERT INTO settings VALUES ('google', ?)").run(await lock(PASSWORD, "r"));
  const google = (sites: string[]) => (u: string, i?: RequestInit) => {
    if (u.includes("/token")) return Response.json({ access_token: "a" }); if (u.endsWith("/sites")) return Response.json({ siteEntry: sites.map(siteUrl => ({ siteUrl, permissionLevel: "siteOwner" })) });
    const q = JSON.parse(i!.body as string); asked.push(q);
    const row = (key: string | undefined, clicks: number, impressions: number, position: number) => ({ keys: key ? [key] : undefined, clicks, impressions, position });
    return Response.json(q.type === "discover" ? { rows: [row(undefined, 90, 900, 0)] } : q.type ? {} : q.dimensions?.[0] === "query" ? { rows: [row("derby", 5, 100, 4), row("derby score", 9, 50, 2)] } : q.dimensions ? { rows: [row("https://a.example/x/", 5, 10, 3), row("https://www.a.example/x/", 1, 10, 5), row("https://games.a.example/solo/", 2, 5, 1)] } : { rows: [row(undefined, 14, 150, 3)] });
  };
  const r = await mocked(google(["sc-domain:a.example"]), () => searchWords(env, PASSWORD, hosts, 7, NOW)); assert.ok(r.state === "ready");
  assert.deepEqual([r.from, r.to, r.total.clicks, r.discover, r.news], ["2026-12-18", "2026-12-24", 14, 90, 0]); assert.deepEqual(r.words.map(w => w.name), ["derby score", "derby"]);
  assert.deepEqual(r.pages.map(p => [p.name, p.clicks, p.position]), [["/x/", 6, 4], ["games.a.example/solo/", 2, 1]]);
  assert.equal(asked[1]!.endDate, "2026-12-17"); assert.match("https://games.a.example/solo/", new RegExp(asked[0]!.dimensionFilterGroups[0]!.filters[0]!.expression)); assert.doesNotMatch("https://old.a.example/", new RegExp(asked[0]!.dimensionFilterGroups[0]!.filters[0]!.expression));
  assert.deepEqual(await mocked(google([]), () => searchWords(env, PASSWORD, hosts, 7, NOW)), { state: "no_site" });
  assert.deepEqual(await mocked(() => new Response("{}", { status: 400 }), () => searchWords(env, PASSWORD, hosts, 7, NOW)), { state: "reconnect" });
});

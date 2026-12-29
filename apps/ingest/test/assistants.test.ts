import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.ts";
import { sessionCookie } from "../src/auth.ts";
import { check } from "../src/insights.ts";
import { addPost, pageOf, posts, why } from "../src/posts.ts";

const SITE = "https://a.example", GAMES = "https://games.a.example", HOME = "https://k.example", SECRET = "correct horse battery", SITES = { site_a: SITE, site_g: { origin: GAMES, part_of: "site_a" } }, IDS = ["site_a", "site_g"], HOUR = 3_600_000;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1";
function setup() {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url); for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  const DB = { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) } as never, env = { DB, SITES, TIME_OFFSET: 330, DASHBOARD_PASSWORD: SECRET } as never;
  return { db, DB, env, ask: (path: string, init?: RequestInit) => worker.fetch(new Request(HOME + path, init), env) };
}
const cookie = async (user = "") => (await sessionCookie(SECRET, Date.now(), user)).split(";")[0]!;
const collect = (ask: ReturnType<typeof setup>["ask"], origin: string, body: unknown) => ask("/v1/collect", { method: "POST", headers: { origin, "content-type": "text/plain", "user-agent": UA }, body: JSON.stringify(body) });
const view = (id: string, session: string, url: string, more = {}) => ({ v: 1, id, site: url.startsWith(GAMES) ? "site_g" : "site_a", type: "pageview", name: "pageview", session, ts: Date.now(), url, path: new URL(url).pathname, by: "input", ...more });

test("a page can be given as a path, an address or a full link, on one's own sites only", () => {
  assert.equal(pageOf("/story/", SITES, IDS), "/story/"); assert.equal(pageOf(" https://www.a.example/story/?utm_source=x#top ", SITES, IDS), "/story/"); assert.equal(pageOf("games.a.example/run/", SITES, IDS), "games.a.example/run/");
  for (const bad of ["", "https://evil.example/", "javascript:alert(1)", 5, "/x".repeat(700)]) assert.equal(pageOf(bad, SITES, IDS), undefined, String(bad));
});

test("each post's visits, reading and games are counted by its own link", async () => {
  const { DB, ask } = setup(), c = await cookie(), make = async (body: object) => (await ask("/api/posts?site=site_a", { method: "POST", headers: { cookie: c }, body: JSON.stringify(body) })).json() as Promise<{ id: string; link: string; error?: string }>;
  const one = await make({ page: "/story/", place: "x", note: "Morning" }), two = await make({ page: SITE + "/story/", place: "x" }), game = await make({ page: GAMES + "/run/", place: "whatsapp" });
  assert.match(one.link, /^https:\/\/a\.example\/story\/\?utm_source=x&utm_medium=social&utm_campaign=kb-[a-z0-9]{6}$/); assert.ok(game.link.startsWith(GAMES + "/run/?utm_source=whatsapp")); assert.notEqual(one.id, two.id);
  assert.equal((await make({ page: "https://evil.example/", place: "x" })).error, "bad_page"); assert.equal((await make({ page: "/", place: "constructor" })).error, "bad_post");
  await collect(ask, SITE, { events: [view("e-0000001", "s1", one.link), view("e-0000002", "s2", one.link), view("e-0000003", "s3", two.link), view("e-0000004", "s4", SITE + "/story/")] });
  await collect(ask, SITE, { leave: { v: 1, id: "leave-001", site: "site_a", url: SITE + "/story/", path: "/story/", scroll: 90, seconds: 60, taps: [], post: one.id } });
  assert.equal((await collect(ask, SITE, { leave: { v: 1, id: "leave-002", site: "site_a", url: SITE + "/story/", path: "/story/", scroll: 90, seconds: 60, taps: [], post: "someone@mail" } })).status, 400);
  await collect(ask, GAMES, { events: [view("e-0000005", "g1", game.link), { ...view("e-0000006", "g1", GAMES + "/run/"), type: "custom", name: "game_start", post: game.id }] });
  const list = await posts(DB, SITES, IDS, Date.now() - HOUR, Date.now() + 1), by = new Map(list.map(p => [p.id, p]));
  assert.deepEqual([one, two, game].map(p => { const r = by.get(p.id)!; return [r.visits, r.starts, r.seconds, r.most]; }), [[2, 0, 60, 1], [1, 0, null, null], [1, 1, null, null]]); assert.equal(list[0]!.id, one.id);
  assert.equal(((await (await ask("/api/posts?site=site_a&period=7&offset=330", { headers: { cookie: c } })).json()) as unknown[]).length, 3); assert.equal((await ask("/api/posts?site=site_a&period=7")).status, 401);
});

test("the alert for a page taking off says where the readers came from", async () => {
  const { db, DB, env } = setup(), now = Date.now(), add = (n: number, source: string | null, kind: string | null, campaign: string | null, path = "/hot/") => { for (let i = 0; i < n; i++) db.prepare("INSERT INTO events (site_id, event_id, schema_version, event_type, event_name, session_id, client_ts, received_at, url, path, origin, user_agent, source, source_kind, campaign) VALUES ('site_a', ?, 1, 'pageview', 'pageview', ?, ?, ?, '', ?, ?, '', ?, ?, ?)").run(crypto.randomUUID(), crypto.randomUUID(), now - 60_000, now - 60_000, path, SITE, source, kind, campaign); };
  add(40, "Reddit", "social", null); add(10, "Google", "search", null);
  const [a] = (await check(env, IDS, now, 330)).filter(x => x.kind === "rise"); assert.equal(a!.detail, "/hot/ had 50 views in the last hour. Mostly from Reddit (80% of the visits)."); assert.equal((await check(env, IDS, now + 1, 330)).length, 0);
  const p = await addPost(DB, SITES, IDS, { page: "/tagged/", place: "whatsapp", note: "Fan group" }, now) as { id: string }; add(9, "WhatsApp", "social", p.id, "/tagged/"); add(3, null, null, null, "/tagged/");
  const ask = (path: string) => why(DB, "site_a", "a.example", "site_a", path, now); assert.equal(await ask("/tagged/"), 'Your WhatsApp post "Fan group" brought 75% of the visits.');
  add(6, null, null, null, "/direct/"); assert.match(await ask("/direct/"), /^100% came without a source/); add(4, "X", "social", null, "/mixed/"); add(3, "Google", "search", null, "/mixed/"); add(3, "games.a.example", "referral", null, "/mixed/"); assert.equal(await ask("/mixed/"), "From several places, most of all X (40%)."); assert.equal(await ask("/none/"), "");
});

const BACK = "https://claude.ai/api/mcp/auth_callback", proof = "a".repeat(50), CHALLENGE = createHash("sha256").update(proof).digest("base64url");
async function connect(s: ReturnType<typeof setup>, user = "", back = BACK, name = "Claude") {
  const reg = await (await s.ask("/oauth/register", { method: "POST", body: JSON.stringify({ client_name: name, redirect_uris: [back] }) })).json() as { client_id: string };
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: back, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "st", resource: HOME + "/mcp" });
  const sent = await s.ask("/oauth/authorize?" + q, { redirect: "manual" }), place = sent.headers.get("location")!; assert.ok(place.startsWith(HOME + "/#allow=")); const asked = decodeURIComponent(place.split("#allow=")[1]!);
  const allow = (yes: boolean, headers: HeadersInit) => s.ask("/api/allow", { method: "POST", headers, body: JSON.stringify({ ask: asked, yes }) });
  const swap = (code: string, more: Record<string, string> = {}) => s.ask("/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: reg.client_id, redirect_uri: back, code_verifier: proof, ...more }) });
  return { asked, allow, swap, code: async () => new URL(((await (await allow(true, { cookie: await cookie(user) })).json()) as { to: string }).to) };
}
const rpc = (s: ReturnType<typeof setup>, key: string | undefined, body: object, headers: Record<string, string> = {}) => s.ask("/mcp", { method: "POST", headers: { ...(key && { authorization: "Bearer " + key }), "content-type": "application/json", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }) });
const tool = async (s: ReturnType<typeof setup>, key: string, name: string, args = {}) => { const r = (await (await rpc(s, key, { method: "tools/call", params: { name, arguments: args } })).json() as { result: { isError?: boolean; content: { text: string }[] } }).result; return { error: r.isError, text: r.content[0]!.text }; };

test("an assistant gets in only with the owner's yes, a one-time code and its proof", async () => {
  const s = setup(), first = await rpc(s, undefined, { method: "tools/list" }); assert.equal(first.status, 401); assert.match(first.headers.get("www-authenticate")!, /resource_metadata="https:\/\/k\.example\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal(((await (await s.ask("/.well-known/oauth-protected-resource/mcp")).json()) as { resource: string }).resource, HOME + "/mcp"); assert.deepEqual(((await (await s.ask("/.well-known/oauth-authorization-server")).json()) as { code_challenge_methods_supported: string[] }).code_challenge_methods_supported, ["S256"]);
  const c = await connect(s); assert.equal((await c.allow(true, {})).status, 401); assert.equal(new URL(((await (await c.allow(false, { cookie: await cookie() })).json()) as { to: string }).to).searchParams.get("error"), "access_denied");
  const back = await c.code(), code = back.searchParams.get("code")!; assert.equal(back.origin + back.pathname, BACK); assert.equal(back.searchParams.get("state"), "st"); assert.equal(back.searchParams.get("iss"), HOME);
  assert.equal((await c.swap(code, { code_verifier: "b".repeat(50) })).status, 400); assert.equal((await c.swap(code)).status, 400, "a code that was tried wrongly is gone");
  const good = (await c.code()).searchParams.get("code")!, got = await (await c.swap(good)).json() as { access_token: string }; assert.equal((await c.swap(good)).status, 400);
  assert.equal((await rpc(s, got.access_token, { method: "tools/list" })).status, 200); assert.equal((await rpc(s, good, { method: "tools/list" })).status, 401);
  assert.ok(!JSON.stringify(s.db.prepare("SELECT * FROM connections").all()).includes(got.access_token));
  const list = await (await s.ask("/api/connections", { headers: { cookie: await cookie() } })).json() as { id: string; name: string; host: string }[]; assert.deepEqual(list.map(x => [x.name, x.host]), [["Claude", "claude.ai"]]);
  await s.ask("/api/connections?id=" + list[0]!.id, { method: "DELETE", headers: { cookie: await cookie() } }); assert.equal((await rpc(s, got.access_token, { method: "tools/list" })).status, 401);
});

test("an app can't borrow Claude's name, use another return address or a changed registration", async () => {
  const s = setup(), post = async (ask: string) => (await s.ask("/api/wish", { method: "POST", headers: { cookie: await cookie() }, body: JSON.stringify({ ask }) })).json() as Promise<{ name?: string; known?: boolean; host?: string; error?: string }>;
  const evil = await connect(s, "", "https://claude.ai.evil.example/cb"); assert.deepEqual(await post(evil.asked), { name: "Claude", host: "claude.ai.evil.example", local: false, known: false });
  const c = await connect(s), q = new URLSearchParams(c.asked); q.set("redirect_uri", "https://evil.example/"); assert.equal((await post(q.toString())).error, "bad_wish"); q.set("redirect_uri", BACK); q.set("client_id", "x" + q.get("client_id")); assert.equal((await post(q.toString())).error, "bad_wish");
  for (const bad of ["http://evil.example/", "javascript:alert(1)", "https://u:p@x.example/"]) assert.equal((await s.ask("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [bad] }) })).status, 400);
  const local = await connect(s, "", "http://localhost/callback"), l = new URLSearchParams(local.asked); l.set("redirect_uri", "http://localhost:3118/callback"); assert.equal((await post(l.toString())).host, "localhost:3118");
});

test("questions are answered for the person's own sites, without rooms or single visitors", async () => {
  const s = setup(), key = async (user = "") => { const c = await connect(s, user); return ((await (await c.swap((await c.code()).searchParams.get("code")!)).json()) as { access_token: string }).access_token; };
  await collect(s.ask, SITE, { events: [view("e-0000001", "s1", SITE + "/story/", { title: "Derby report", referrer: "https://www.google.com/" }), view("e-0000002", "s1", SITE + "/other/")] }); await collect(s.ask, GAMES, { events: [view("e-0000003", "g1", GAMES + "/auction/room-secret1")] });
  const k = await key(), o = JSON.parse((await tool(s, k, "overview", { period: "today" })).text); assert.equal(o.visits, 2); assert.equal(o.website, "a.example"); assert.ok(o.sources.some((x: { name: string }) => x.name === "Google"));
  const p = await tool(s, k, "pages", { search: "derby" }); assert.equal(JSON.parse(p.text).pages[0].page, "/story/"); assert.equal(JSON.parse(p.text).found, 1);
  for (const t of ["overview", "pages", "new_stories", "authors_and_sections", "games", "posts", "live_now", "alerts"]) { const r = await tool(s, k, t); assert.ok(!r.error, t + ": " + r.text); assert.ok(!r.text.includes("room-secret1"), t); assert.ok(!/s1|"g1"/.test(r.text), t); }
  assert.match((await tool(s, k, "google_searches")).text, /isn't connected/); assert.ok((await tool(s, k, "games", { period: "365" })).error); assert.ok(!(await tool(s, k, "overview", { period: 365 })).error); assert.match((await tool(s, k, "overview", { site: "b.example" })).text, /Choose one of: a\.example/);
  s.db.exec("INSERT INTO users VALUES ('abc123', 'b@b.example', 1, 'google', '1', NULL, 0); INSERT INTO user_sites VALUES ('u_b', 'abc123', 'https://b.example', 0)");
  const other = await key("abc123"), b = JSON.parse((await tool(s, other, "overview")).text); assert.equal(b.website, "b.example"); assert.equal(b.visits, 0); assert.match((await tool(s, other, "overview", { site: "a.example" })).text, /Choose one of: b\.example/);
  await s.ask("/api/people?id=abc123", { method: "DELETE", headers: { cookie: await cookie() } }); assert.equal((await rpc(s, other, { method: "tools/list" })).status, 401);
});

test("speaks both the sessionless protocol and the ones before it", async () => {
  const s = setup(), c = await connect(s), k = ((await (await c.swap((await c.code()).searchParams.get("code")!)).json()) as { access_token: string }).access_token, body = async (r: Promise<Response>) => { const x = await r; return { status: x.status, ...(await x.json() as { result?: Record<string, unknown>; error?: { code: number; data?: unknown } }) }; };
  const old = await body(rpc(s, k, { method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } })); assert.equal(old.result!.protocolVersion, "2025-06-18"); assert.equal((await s.ask("/mcp", { method: "POST", headers: { authorization: "Bearer " + k }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) })).status, 202);
  const _meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28" }, h = (m: string, more = {}) => ({ "mcp-protocol-version": "2026-07-28", "mcp-method": m, ...more });
  const list = await body(rpc(s, k, { method: "tools/list", params: { _meta } }, h("tools/list"))); assert.equal(list.result!.resultType, "complete"); assert.ok((list.result!.tools as { annotations: { readOnlyHint: boolean } }[]).every(t => t.annotations.readOnlyHint));
  assert.ok((await body(rpc(s, k, { method: "server/discover", params: { _meta } }, h("server/discover")))).result!.supportedVersions); assert.equal((await body(rpc(s, k, { method: "tools/call", params: { _meta, name: "alerts" } }, h("tools/call", { "mcp-name": "games" })))).error!.code, -32020);
  assert.equal((await body(rpc(s, k, { method: "tools/call", params: { _meta, name: "alerts" } }, h("tools/call", { "mcp-name": "alerts" })))).status, 200); assert.equal((await body(rpc(s, k, { method: "tools/list" }, { "mcp-protocol-version": "1900-01-01" }))).error!.code, -32022); assert.equal((await body(rpc(s, k, { method: "x/y", params: { _meta } }, h("x/y")))).status, 404);
  assert.equal((await s.ask("/mcp", { headers: { authorization: "Bearer " + k } })).status, 405);
});

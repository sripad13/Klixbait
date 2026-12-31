// Three accounts, one site each, and nobody sees anyone else's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { rootOf } from "../src/index.ts";
import { cleanEmail, me, siteOrigin } from "../src/accounts.ts";
import { person } from "../src/oauth.ts";

const SITES = { site_a: "https://a.example", site_g: { origin: "https://games.a.example", part_of: "site_a" } }, PASSWORD = "correct horse battery", K = "ab".repeat(32), HOME = "https://k.example";
const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36";
function world(more: Record<string, unknown> = {}) {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({ bind: (...a: unknown[]) => stmt(sql, a), all: async () => ({ results: db.prepare(sql).all(...args as never[]).map(r => ({ ...r })) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args as never[]).changes) } }) });
  const DB = { prepare: (s: string) => stmt(s), batch: (l: ReturnType<typeof stmt>[]) => Promise.all(l.map(s => s.all())) }, env = { SITES, DB, DASHBOARD_PASSWORD: PASSWORD, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsec", GOOGLE_LOGIN: "on", ...more } as never;
  const call = async (path: string, cookie = "", method = "GET", body?: unknown) => { const r = await worker.fetch(new Request(HOME + path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env); return { status: r.status, body: await r.clone().json().catch(() => null) as never as Record<string, unknown>, to: r.headers.get("location"), cookies: r.headers.getSetCookie().map(c => c.split(";")[0]!) }; };
  const join = async (email: string, key = K) => (await call("/api/signup", "", "POST", { email, key })).cookies[0] ?? "";
  const visit = async (origin: string, site: string, path = "/", id = "ev" + Math.random().toString(36).slice(2, 12) + "0000") => { const r = new Request(HOME + "/v1/collect", { method: "POST", headers: { origin, "content-type": "text/plain", "user-agent": UA }, body: JSON.stringify({ events: [{ v: 1, id, site, type: "pageview", name: "pageview", session: "s" + id, ts: 1, url: origin + path, path, by: "input" }] }) }); return (await worker.fetch(r, env)).status; };
  return { db, env, call, join, visit, owner: async () => (await call("/api/login", "", "POST", { password: PASSWORD })).cookies[0]! };
}
const jwt = (o: object) => "h." + Buffer.from(JSON.stringify(o)).toString("base64url") + ".s", soon = () => Math.floor(Date.now() / 1000) + 600;
async function mocked<T>(reply: (u: string, i?: RequestInit) => Response, run: () => Promise<T>): Promise<T> { const real = globalThis.fetch; globalThis.fetch = (async (u: string, i?: RequestInit) => reply(String(u), i)) as never; try { return await run(); } finally { globalThis.fetch = real; } }

test("email login: checked address, no password kept, and one answer for every wrong try", async () => {
  assert.equal(cleanEmail(" Ann@Site.COM "), "ann@site.com"); for (const bad of ["ann", "a@b", "a b@c.com", "<a>@b.com", 5, "x".repeat(200) + "@b.com"]) assert.equal(cleanEmail(bad), undefined);
  const w = world(), c = await w.join("Ann@Site.com"); assert.ok(c);
  const me = (await w.call("/api/me", c)).body; assert.deepEqual(me, { owner: false, email: "ann@site.com", verified: false, provider: "email", sites: [] });
  assert.ok(!(w.db.prepare("SELECT secret FROM users").get()!.secret as string).includes(K));
  assert.equal((await w.call("/api/signup", "", "POST", { email: "ann@site.com", key: "cd".repeat(32) })).body.error, "email_taken");
  assert.equal((await w.call("/api/signup", "", "POST", { email: "b@site.com", key: "plain password" })).body.error, "bad_password");
  assert.equal((await w.call("/api/signin", "", "POST", { email: "ann@site.com", key: K })).status, 200);
  for (const body of [{ email: "ann@site.com", key: "cd".repeat(32) }, { email: "nobody@site.com", key: K }, null]) assert.deepEqual((await w.call("/api/signin", "", "POST", body)).body, { error: "wrong_login" });
});
test("three accounts and no more, also when four arrive together", async () => {
  const w = world(); assert.equal((await w.call("/api/start")).body.left, 3);
  const got = await Promise.all([1, 2, 3, 4].map(i => w.call("/api/signup", "", "POST", { email: `p${i}@site.com`, key: K })));
  assert.deepEqual(got.map(g => g.status).sort(), [200, 200, 200, 403]); assert.equal((await w.call("/api/start")).body.left, 0);
  const owner = await w.owner(), list = (await w.call("/api/people", owner)).body as never as { id: string; email: string }[]; assert.equal(list.length, 3);
  await w.call("/api/people?id=" + list[0]!.id, owner, "DELETE"); assert.equal((await w.call("/api/start")).body.left, 1); assert.ok(await w.join("p9@site.com"));
});
test("one public website each, and never the owner's", async () => {
  assert.equal(siteOrigin("Example.com/page?x=1"), "https://example.com"); assert.equal(siteOrigin(" https://www.example.co.in/ "), "https://www.example.co.in");
  for (const bad of ["", "localhost", "http://example.com", "https://1.2.3.4", "https://example.com:8080", "https://me@example.com", "javascript:alert(1)", "x.local", "a b.com", 5]) assert.equal(siteOrigin(bad), undefined, String(bad));
  const w = world({ SITES: { site_a: "https://main.com" } }), a = await w.join("a@x.com"), b = await w.join("b@x.com"), add = (c: string, address: string) => w.call("/api/site", c, "POST", { address });
  for (const mine of ["main.com", "www.main.com", "blog.main.com"]) assert.equal((await add(a, mine)).body.error, "site_taken", mine);
  assert.equal((await add(a, "first.com")).status, 200); assert.equal((await add(a, "second.com")).body.error, "one_site");
  assert.equal((await add(b, "www.first.com")).body.error, "site_taken"); assert.equal((await add(b, "second.com")).status, 200);
  assert.equal((await add(await w.owner(), "third.com")).status, 404);
});
test("an account sees its own site and nothing of anyone else's", async () => {
  const w = world(), a = await w.join("a@x.com"), b = await w.join("b@x.com"), owner = await w.owner();
  const A = (await w.call("/api/site", a, "POST", { address: "first.com" })).body.id as string, B = (await w.call("/api/site", b, "POST", { address: "second.com" })).body.id as string;
  assert.equal(await w.visit("https://first.com", A, "/secret-a"), 202); assert.equal(await w.visit("https://www.second.com", B, "/b"), 202, "www. is the same site"); assert.equal(await w.visit("https://first.com", B), 400, "one site can't write into another"); assert.equal(await w.visit("https://third.com", A), 403);
  const views = async (c: string, s: string) => { const r = await w.call(`/api/report?site=${s}&days=7`, c); return r.status === 200 ? (r.body.totals as { views: number }).views : r.status; };
  assert.deepEqual([await views(a, A), await views(b, B)], [1, 1]);
  const every = ["report", "insights", "games", "goals", "page", "bots", "stories", "search", "live", "alerts", "shares", "notes"];
  for (const p of every) for (const [c, s] of [[a, B], [b, A], [a, "site_a"], [a, "site_g"], [owner, A]] as const) assert.equal((await w.call(`/api/${p}?site=${s}&days=7&name=%2F`, c)).status, 404, p + " " + s);
  for (const p of ["goals", "notes", "shares"]) { assert.equal((await w.call(`/api/${p}?site=${B}`, a, "POST", { name: "x" })).status, 404); assert.equal((await w.call(`/api/${p}?site=${B}&id=1`, a, "DELETE")).status, 404); }
  { const o = await w.owner(); w.db.exec("INSERT INTO push (endpoint, created, owner) VALUES ('x', 1, '')"); await w.call("/api/people", o, "DELETE"); assert.equal(w.db.prepare("SELECT count(*) AS n FROM push").get()!.n, 1, "no name, nobody removed"); }
  assert.equal((await w.call("/api/people", a)).status, 404); assert.equal((await w.call("/api/people?id=1", a, "DELETE")).status, 404);
  assert.deepEqual(((await w.call("/api/me", owner)).body.sites as { id: string }[]).map(s => s.id), ["site_a"]);
  const key = (await w.call(`/api/shares?site=${A}`, a, "POST", { name: "Sponsor" })).body.key as string, shared = await worker.fetch(new Request(HOME + "/api/shared?days=7", { headers: { "x-share": key } }), w.env); assert.equal((await shared.json() as { site: string }).site, "first.com");
  w.db.exec(`INSERT INTO alerts (site_id, id, at, kind, title, detail) VALUES ('site_a', '1', ${Date.now()}, 'rise', 'Owner only', ''), ('${B}', '2', ${Date.now() - 1000}, 'rise', 'For b', '')`);
  const latest = async (c: string) => ((await w.call("/api/push/latest", c)).body as never as { title: string }[]).map(x => x.title); assert.deepEqual([await latest(a), await latest(b), await latest(owner)], [[], ["For b"], ["Owner only"]]);
});
test("a changed cookie is no login, and a removed account is out at once with its figures", async () => {
  const w = world(), a = await w.join("a@x.com"), b = await w.join("b@x.com"), id = (c: string) => c.split("=")[1]!.split(".")[1]!;
  assert.equal((await w.call("/api/me", a.replace(id(a), id(b)))).status, 401); assert.equal((await w.call("/api/me", a.replace("." + id(a), ""))).status, 401, "not the owner either");
  const A = (await w.call("/api/site", a, "POST", { address: "first.com" })).body.id as string; await w.visit("https://first.com", A);
  assert.equal((await w.call("/api/account", a, "DELETE")).status, 200); assert.equal((await w.call("/api/me", a)).status, 401);
  for (const t of ["events", "user_sites"]) assert.equal(w.db.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n, 0, t); assert.equal(await w.visit("https://first.com", A), 403);
});
test("a device gets the alerts of the account that signed it up", async () => {
  const w = world(), a = await w.join("a@x.com"), owner = await w.owner(), device = { endpoint: "https://web.push.apple.com/a" };
  await mocked(() => new Response(null, { status: 201 }), async () => { await w.call("/api/push", owner, "POST", device); assert.equal(w.db.prepare("SELECT owner FROM push").get()!.owner, ""); await w.call("/api/push", a, "POST", device); });
  assert.deepEqual(w.db.prepare("SELECT owner <> '' AS theirs FROM push").all().map(r => r.theirs), [1]);
});

test("a provider's answer counts only if it is meant for us and still valid", () => {
  const good = { iss: "https://accounts.google.com", aud: "gid", exp: soon(), sub: "1", email: "Ann@x.com", email_verified: true }, now = Date.now();
  assert.deepEqual(person("google", jwt(good), "gid", now), { provider: "google", subject: "1", email: "ann@x.com", verified: true });
  for (const bad of [{ aud: "other" }, { iss: "https://evil.example" }, { exp: 1 }, { sub: "" }, { email: undefined }]) assert.equal(person("google", jwt({ ...good, ...bad }), "gid", now), undefined); assert.equal(person("google", undefined, "gid", now), undefined);
});
test("Google login: same browser only, one account per person, and an unverified email is never merged", async () => {
  const w = world({ OWNER_EMAIL: "Boss@x.com" });
  const login = async (o: object, flowFrom?: string) => { const s = await w.call("/api/google/login"), state = new URL(s.to!).searchParams.get("state")!; return mocked(() => Response.json({ id_token: jwt({ iss: "https://accounts.google.com", aud: "gid", exp: soon(), sub: "1", email: "ann@x.com", email_verified: true, ...o }) }), () => w.call(`/api/google/callback?code=c&state=${state}`, flowFrom ?? s.cookies[0]!)); };
  assert.equal(new URL((await w.call("/api/google/login")).to!).searchParams.get("scope"), "openid email");
  assert.equal((await login({}, "")).to, HOME + "/#login=cancelled"); assert.equal(w.db.prepare("SELECT count(*) AS n FROM users").get()!.n, 0);
  const one = await login({}), two = await login({}); assert.equal(one.to, HOME + "/#overview"); assert.equal(w.db.prepare("SELECT count(*) AS n FROM users").get()!.n, 1); assert.equal((await w.call("/api/me", two.cookies[1]!)).body.verified, true);
  await w.join("bob@x.com"); assert.equal((await login({ sub: "2", email: "bob@x.com" })).to, HOME + "/#login=other_method");
  const boss = await login({ sub: "3", email: "boss@x.com" }); assert.equal((await w.call("/api/me", boss.cookies[1]!)).body.owner, true); assert.equal((await login({ sub: "4", email: "boss@x.com", email_verified: false })).cookies.length, 2);
  assert.equal((await w.call("/api/me", (await login({ sub: "4", email: "boss@x.com", email_verified: false })).cookies[1]!)).body.owner, false, "only a verified address is the owner's");
  assert.equal((await login({ sub: "5", email: "last@x.com" })).to, HOME + "/#login=full");
});
test("with its switch off, Google login is closed, also to a ticket from before", async () => {
  const on = world(), s = await on.call("/api/google/login"), state = new URL(s.to!).searchParams.get("state")!, off = world({ GOOGLE_LOGIN: "off" });
  assert.equal((await off.call("/api/start")).body.google, false); assert.equal((await off.call("/api/google/login")).to, HOME + "/#login");
  assert.equal((await off.call(`/api/google/callback?code=c&state=${state}`, s.cookies[0]!)).to, HOME + "/#login=cancelled"); assert.equal(off.db.prepare("SELECT count(*) AS n FROM users").get()!.n, 0);
  assert.equal(new URL((await off.call("/api/google/start", await off.owner())).to!).host, "accounts.google.com", "search words still connect");
});
test("a login ticket can't be used to connect Search Console, and each account has its own connection", async () => {
  const w = world(), a = await w.join("a@x.com"); await w.call("/api/site", a, "POST", { address: "first.com" });
  const s = await w.call("/api/google/start", a), state = new URL(s.to!).searchParams.get("state")!;
  await mocked(() => Response.json({ refresh_token: "r" }), () => w.call(`/api/google/callback?code=c&state=${state}`, s.cookies[0]!));
  assert.match(w.db.prepare("SELECT key FROM settings").get()!.key as string, /^google:[0-9a-f]{24}$/);
  const l = await w.call("/api/google/login"), other = new URL(l.to!).searchParams.get("state")!.replace(".login.", ".search."); await mocked(() => Response.json({ refresh_token: "r" }), () => w.call(`/api/google/callback?code=c&state=${other}`, l.cookies[0]!)); assert.equal(w.db.prepare("SELECT count(*) AS n FROM settings").get()!.n, 1);
});
test("Apple login: hidden until its keys are there, then signed the way Apple asks", async () => {
  assert.equal((await world().call("/api/start")).body.apple, false); assert.equal((await world().call("/api/apple/login")).to, HOME + "/#login");
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair, pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey) as ArrayBuffer).toString("base64")}\n-----END PRIVATE KEY-----`;
  const w = world({ APPLE_SERVICES_ID: "com.k.web", APPLE_TEAM_ID: "TEAM", APPLE_KEY_ID: "KEY", APPLE_KEY: pem }), s = await w.call("/api/apple/login"), to = new URL(s.to!); assert.equal(to.searchParams.get("response_mode"), "form_post"); assert.equal(to.searchParams.get("redirect_uri"), HOME + "/api/apple/callback");
  let sent = ""; const r = await mocked((_u, i) => { sent = String((i!.body as URLSearchParams).get("client_secret")); return Response.json({ id_token: jwt({ iss: "https://appleid.apple.com", aud: "com.k.web", exp: soon(), sub: "ap1", email: "x@privaterelay.appleid.com", email_verified: "true" }) }); }, () => worker.fetch(new Request(HOME + "/api/apple/callback", { method: "POST", headers: { cookie: s.cookies[0]!, "content-type": "application/x-www-form-urlencoded", origin: "https://appleid.apple.com" }, body: new URLSearchParams({ code: "c", state: to.searchParams.get("state")! }) }), w.env));
  assert.equal(r.headers.get("location"), HOME + "/#overview"); assert.deepEqual({ ...w.db.prepare("SELECT provider, verified FROM users").get() }, { provider: "apple", verified: 1 });
  const [h, p, sig] = sent.split(".") as [string, string, string]; assert.equal(JSON.parse(Buffer.from(h, "base64url").toString()).kid, "KEY"); assert.equal(JSON.parse(Buffer.from(p, "base64url").toString()).iss, "TEAM"); assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, Uint8Array.from(Buffer.from(sig, "base64url")), new TextEncoder().encode(h + "." + p)));
});

test("a site made of several addresses goes by its own name", () => {
  const sites = { site_w: { origin: "https://work.b.example", name: "b.example" }, site_blog: { origin: "https://blog.b.example", part_of: "site_w" }, site_a: "https://a.example" };
  assert.deepEqual(me(sites).sites, [{ id: "site_w", name: "b.example" }, { id: "site_a", name: "a.example" }]); assert.equal(rootOf(sites, "site_w"), "b.example"); assert.equal(rootOf(sites, "site_blog"), "blog.b.example");
});

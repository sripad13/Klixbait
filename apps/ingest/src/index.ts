import { checkPassword, clearCookie, ready, sessionCookie, signedIn } from "./auth.ts";
import { consume } from "./consume.ts";
import { context, isBot, sourceOf, type Context, type Source } from "./context.ts";
import { bots, clear, isLife, settle, validAlive, verdict, type Life } from "./bots.ts";
import { account, type Account, addSite, enter, me, people, placesLeft, removeSite, removeUser, signIn, signUp, twin, userSites, withPeople } from "./accounts.ts";
import { googleAddress, googlePerson, googleReady, boxFor, keepAccess, openBox, searchWords } from "./google.ts";
import { forgetImport, importMonth, importState, importStories, coverage } from "./import.ts";
import { appleAddress, applePerson, appleReady, go, redeem, ticket, usedTicket, type AppleEnv } from "./oauth.ts";
import { addDevice, pushKeys, removeDevice, wake } from "./push.ts";
import { forgetReads, keep, Resting, type Ask } from "./keep.ts";
import { stories } from "./stories.ts";
import { validLeave, writeEvents, writeLeave } from "./write.ts";
import { readPeriod, type Period } from "./period.ts";
import { forgetPlaces, live, markOwn, reportOver, SITES } from "./report.ts";
import { addDays, dayOf, yearBefore } from "./day.ts";
import { addNote, daysReport, lastYear, notes, rollUp, totalsBetween } from "./history.ts";
import type { Report, Totals } from "./types.ts";
import { addGoal, addShare, alerts, check, goals, onePage, sharedReport } from "./insights.ts";
import { games, insights } from "./reading.ts";
import { addPost, isTag, posts } from "./posts.ts";
import { answer, askToSignIn, connections, disconnect, holder, oauth, wish } from "./connect.ts";
import { mcp } from "./mcp.ts";
export interface Env extends AppleEnv { EVENTS_QUEUE: Queue<EventBatchMessage>; DB: D1Database; ASSETS?: Fetcher; LOGIN_LIMIT?: RateLimit; GUEST_LIMIT?: RateLimit; DASHBOARD_PASSWORD?: string; OWNER_EMAIL?: string; ALERT_URL?: string; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; GOOGLE_LOGIN?: string; TIME_OFFSET?: number; /** rows the database may read a day; 0 on the paid plan */ DAILY_READS?: number; SITES: Record<string, Site> }
/** The one origin that may send events for a site id. With `part_of`, its traffic is reported inside that other site. `name` is shown in place of the address, for a site made of several. */
export type Site = string | { origin: string; part_of?: string; name?: string };
export const originOf = (s: Site) => typeof s === "string" ? s : s.origin;
export const nameOf = (s: Site) => (typeof s === "string" ? undefined : s.name) ?? new URL(originOf(s)).host;
/** Reported on its own, not inside another site. */
export const isWhole = (s: Site) => typeof s === "string" || !s.part_of;
/** An address with and without "www." is the same website. */
export const fits = (s: Site, origin: string) => originOf(s) === origin || originOf(s) === twin(origin);
/** The bare address of a site, without "www.". */
export const rootOf = (sites: Env["SITES"], id: string) => nameOf(sites[id]!).replace(/^www\.|:\d+$/g, "");
/** The site itself first, then the ones reported inside it. */
const withParts = (sites: Env["SITES"], id: string) => [id, ...Object.keys(sites).filter(k => { const s = sites[k]!; return typeof s !== "string" && s.part_of === id; })];
export type EventMessage = { v: 1; id: string; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean>; receivedAt: number; origin: string; bot?: string; back?: number; post?: string } & Context & Source;
export type EventBatchMessage = { schemaVersion: 1; events: EventMessage[] };
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const isAllowed = (origin: string, env: Env) => Object.values(env.SITES).some(s => fits(s, origin));
function corsHeaders(origin: string, env: Env): HeadersInit {
  return { "access-control-allow-origin": isAllowed(origin, env) ? origin : "null", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" };
}
type BrowserEvent = Pick<EventMessage, "v" | "id" | "site" | "type" | "name" | "session" | "ts" | "url" | "path" | "referrer" | "title" | "properties" | "back" | "post"> & { by?: Life };
function validEvent(value: unknown, requestOrigin: string, sites: Env["SITES"]): value is BrowserEvent {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  if (!(e.v === 1 && typeof e.id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(e.id) && typeof e.site === "string" && Object.hasOwn(sites, e.site) && fits(sites[e.site]!, requestOrigin) &&
    (e.type === "pageview" || e.type === "custom") && typeof e.name === "string" &&
    e.name.length > 0 && e.name.length <= 80 && typeof e.session === "string" &&
    e.session.length <= 100 && typeof e.ts === "number" && Number.isFinite(e.ts) &&
    typeof e.url === "string" && e.url.length <= 2048 && typeof e.path === "string" &&
    e.path.length <= 1024)) return false;
  try {
    const page = new URL(e.url);
    if (page.origin !== requestOrigin || page.pathname !== e.path) return false;
  } catch { return false; }
  if (e.title !== undefined && (typeof e.title !== "string" || e.title.length > 200)) return false;
  if (e.referrer !== undefined && (typeof e.referrer !== "string" || e.referrer.length > 2048)) return false;
  if (e.by !== undefined && !isLife(e.by)) return false;
  if (e.post !== undefined && !isTag(e.post)) return false;
  if (e.back !== undefined && !(Number.isInteger(e.back) && (e.back as number) >= -1 && (e.back as number) <= 3650)) return false;
  if (e.properties !== undefined) {
    if (!e.properties || typeof e.properties !== "object" || Array.isArray(e.properties)) return false;
    const entries = Object.entries(e.properties as Record<string, unknown>);
    if (entries.length > 20 || entries.some(([key, val]) =>
      key.length > 40 || (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean") ||
      (typeof val === "string" && val.length > 120) || (typeof val === "number" && !Number.isFinite(val))
    )) return false;
  }
  return true;
}
/** Signing in with Google has its own switch, so it can be off while the search words keep their connection. */
const googleLogin = (env: Env) => env.GOOGLE_LOGIN === "on" && googleReady(env);
const MAX_BODY = 8000;
const hostsOf = (sites: Env["SITES"], ids: string[]) => Object.fromEntries(ids.map(id => [id, new URL(originOf(sites[id]!)).host]));
const HOUR = 3_600_000, NONE: Totals = { visits: 0, views: 0, bounces: 0, events: 0, seconds: null };
/** Hours come from the visits themselves, whole days from the daily totals. A comparison is only made with a stretch that was measured in full. */
export async function anyReport(env: Env, db: D1Database, ids: string[], p: Period, offset: number, now: number): Promise<Report> {
  const own = Number(env.TIME_OFFSET ?? 0), got = await coverage(db, ids), days = () => daysReport(db, ids, hostsOf(env.SITES, ids), p, own, now, offset);
  const began = (await db.prepare(`SELECT min(received_at) AS at FROM events WHERE ${SITES}`).bind(JSON.stringify(ids)).all<{ at: number | null }>()).results[0]?.at ?? null;
  let r: Report, full = true;
  if (!p.hourly) { r = await days(); const start = p.year ? yearBefore(p.first) : addDays(p.first, -p.days); full = got ? got.since <= start : began === null || dayOf(began, own) <= start; }
  // Google Analytics gives days, not hours.
  else if (got && p.hourly === "day" && p.last <= got.imported) { r = await days(); full = got.since < p.first; }
  else {
    const before = p.from - (p.hourly === "day" ? 24 * HOUR : p.to - p.from), eve = addDays(p.first, -1), share = p.over ? 1 : (p.to - p.from) / (24 * HOUR); r = { ...await reportOver(db, ids, p.from, p.to, before, HOUR, Math.floor((p.to - p.from) / HOUR) + 1), over: p.over };
    if (p.hourly === "day" && got && got.since <= eve && eve <= got.imported) r = { ...r, previous: await totalsBetween(db, ids, eve, eve, share, share) };
    else full = began === null || began <= before + HOUR;
    if (began !== null && began > p.from + HOUR) full = false;
  }
  const compare = p.hourly !== "rolling" && !p.year && (!got || got.since <= yearBefore(p.first)) && full;
  return { ...r, ...got, began, sources: markOwn(r.sources, rootOf(env.SITES, ids[0]!)), ...(!full && { previous: NONE }), lastYear: compare ? await lastYear(db, ids, p.from, p.to, p.clock) : null };
}
/** The reports about one site, for the dashboard and for AI assistants. `env` holds only what this person may see. undefined: no such period. null: the day's allowance is used up. */
async function figures(env: Env, secret: string, who: string, site: string, what: string, url: { period: string; offset: number; name?: string; fresh?: boolean }, now: number): Promise<unknown> {
  const { offset, name = "" } = url, own = Number(env.TIME_OFFSET ?? 0), period = readPeriod(url.period, offset, own, now, what === "report"); if (!period) return undefined;
  const ids = withParts(env.SITES, site), { from, to, clock } = period, limit = Number(env.DAILY_READS ?? 0);
  if (what === "search") return searchWords(env, secret, ids.map(i => new URL(originOf(env.SITES[i]!)).hostname), period.days, period.over ? Math.min(now, to + 72 * HOUR) : now, who);
  if (what === "posts") return posts(env.DB, env.SITES, ids, from, to);
  // Goals can change at any time, so they aren't kept.
  const ask: Ask = { key: `${what}/${period.key}/${offset}${what === "page" ? "/" + encodeURIComponent(name) : ""}`, ids, from, fresh: what === "goals" || !!url.fresh, who, now, limit };
  return keep<unknown>(env.DB, ask, async db => what === "report" ? anyReport(env, db, ids, period, offset, now) : what === "insights" ? insights(db, ids, from, to, clock) : what === "games" ? games(db, ids, from, to, clock) : what === "bots" ? bots(db, ids, hostsOf(env.SITES, ids), from, to, clock) : what === "stories" ? stories(db, ids, from, now, own, to)
    : what === "goals" ? (await goals(db, ids, from, to)).map(g => ({ ...g, sources: markOwn(g.sources, rootOf(env.SITES, site)) })) : await onePage(db, env.SITES, ids, name, from, to, clock) ?? { error: "unknown_page" }).catch(resting);
}
const resting = (e: unknown) => { if (e instanceof Resting) return null; throw e; };
/** What an account may see. */
const only = (all: Env, mine?: Account): Env => mine ? { ...all, SITES: mine.site ? { [mine.site]: mine.origin! } : {} } : all;
/** AI assistants: signing in, then questions. No cookie is read here. */
async function assistants(request: Request, all: Env, url: URL): Promise<Response> {
  const secret = all.DASHBOARD_PASSWORD, now = Date.now(); if (!ready(secret)) return json({ error: "not_configured" }, 503);
  if (url.pathname !== "/mcp") {
    if (request.method === "POST" && all.GUEST_LIMIT && !(await all.GUEST_LIMIT.limit({ key: "oauth:" + (request.headers.get("cf-connecting-ip") || "unknown") })).success) return json({ error: "temporarily_unavailable" }, 429);
    return await oauth(request, all.DB, secret, url, now) ?? json({ error: "not_found" }, 404);
  }
  const who = await holder(all.DB, secret, request.headers.get("authorization"), now), mine = who ? await account(all.DB, who) : undefined;
  if (who === undefined || (who && !mine)) return askToSignIn(url.origin);
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const env = only(all, mine), offset = Number(env.TIME_OFFSET ?? 0);
  return mcp(request, { sites: me(env.SITES, mine).sites, offset, now, figures: (what, site, period) => figures(env, secret, who, site, what, { period, offset }, now), live: site => live(env.DB, withParts(env.SITES, site), now), alerts: site => alerts(env.DB, withParts(env.SITES, site)) });
}
/** Private dashboard API. Everything except signing in needs the session cookie. */
async function api(request: Request, all: Env, url: URL): Promise<Response> {
  const secret = all.DASHBOARD_PASSWORD, now = Date.now(), route = request.method + " " + url.pathname;
  if (!ready(secret)) return json({ error: "not_configured" }, 503);
  const body = async () => { const raw = await request.text(); try { return raw.length <= MAX_BODY ? JSON.parse(raw) as unknown : null; } catch { return null; } };
  const limit = Number(all.DAILY_READS ?? 0);
  const welcome = async (user: string) => json({ ok: true }, 200, { "set-cookie": await sessionCookie(secret, now, user) });
  if (route === "GET /api/start") return json({ google: googleLogin(all), apple: appleReady(all), left: await placesLeft(all.DB) });
  if (route === "POST /api/login" || route === "POST /api/signin" || route === "POST /api/signup") {
    if (all.LOGIN_LIMIT && !(await all.LOGIN_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" })).success) return json({ error: "too_many" }, 429);
    const given = await body();
    if (route === "POST /api/signin") { const found = await signIn(all.DB, given); return found ? welcome(found.user) : json({ error: "wrong_login" }, 401); }
    if (route === "POST /api/signup") { const made = await signUp(all.DB, given, now); return "user" in made ? welcome(made.user) : json(made, made.error === "full" ? 403 : 400); }
    if (!await checkPassword(secret, (given as { password?: unknown } | null)?.password)) return json({ error: "wrong_password" }, 401);
    return welcome("");
  }
  if (route === "POST /api/logout") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  // A shared link opens one read-only report. Its secret comes in a header, so it stays out of logs.
  if (route === "GET /api/shared") {
    const offset = Number(url.searchParams.get("offset") || 0), period = periodOf(url, offset, all, now, true);
    const everyone = await withPeople(all, now);
    if (!period) return json({ error: "bad_range" }, 400);
    const found = await sharedReport(all.DB, request.headers.get("x-share") || "", id => Object.hasOwn(everyone.SITES, id) ? withParts(everyone.SITES, id) : [], ids => keep(all.DB, { key: `report/${period.key}/${offset}`, ids, from: period.from, fresh: false, who: "link", now, limit }, db => anyReport(everyone, db, ids, period, offset, now))).catch(resting);
    if (found === null) return json({ error: "resting" }, 503);
    return found ? json({ ...found, site: nameOf(everyone.SITES[found.site]!) }) : json({ error: "no_share" }, 404);
  }
  if (route === "GET /api/google/login" || route === "GET /api/apple/login") {
    const google = url.pathname.includes("google"); if (!(google ? googleLogin(all) : appleReady(all))) return go(url.origin + "/#login");
    const t = await ticket(secret, "login", now); return go(google ? googleAddress(all, url.origin, t.state, "login") : appleAddress(all, url.origin, t.state), t.cookie);
  }
  if (route === "GET /api/google/callback" || route === "POST /api/apple/callback") {
    const google = url.pathname.includes("google"), form = google ? url.searchParams : new URLSearchParams((await request.text()).slice(0, 8000)), code = form.get("code"), why = await redeem(secret, form.get("state"), request.headers.get("cookie"), now), home = (hash: string, ...c: string[]) => go(url.origin + "/#" + hash, usedTicket, ...c);
    // "search-<account>" or "history-<account>", empty for the owner: whose figures were asked for is part of the signed ticket.
    const [what, whose = ""] = (why ?? "").split("-");
    if (google && (what === "search" || what === "history")) { if (code) await keepAccess(all, secret, url.origin, code, what === "search" ? boxFor(whose) : "ga:" + whose); return home(what); }
    if (why !== "login" || !code || (google && !googleLogin(all))) return home("login=cancelled");
    const who = google ? await googlePerson(all, url.origin, code, now) : await applePerson(all, url.origin, code, now); if (!who) return home("login=cancelled");
    if (who.verified && all.OWNER_EMAIL && who.email === all.OWNER_EMAIL.trim().toLowerCase()) return home("overview", await sessionCookie(secret, now));
    const made = await enter(all.DB, who, now); return "error" in made ? home("login=" + made.error) : home("overview", await sessionCookie(secret, now, made.user));
  }
  const user = await signedIn(secret, request.headers.get("cookie"), now), mine = user ? await account(all.DB, user) : undefined;
  if (user === undefined || (user && !mine)) return json({ error: "signed_out" }, 401);
  // From here on `env` knows only the sites this person may see, so nothing below can reach another account's.
  const env = only(all, mine);
  if (route === "GET /api/me") return json(me(env.SITES, mine));
  if (route === "GET /api/connections") return json(await connections(env.DB, user));
  if (route === "DELETE /api/connections") { await disconnect(env.DB, user, url.searchParams.get("id") || ""); return json({ ok: true }); }
  // An assistant asks to be let in: first what it is, then the answer.
  if (route === "POST /api/wish") { const w = await wish(secret, (await body() as { ask?: unknown } | null)?.ask, url.origin); return json(w, "error" in w ? 400 : 200); }
  if (route === "POST /api/allow") { const a = await answer(env.DB, secret, user, await body(), url.origin, now); return json(a, "error" in a ? 400 : 200); }
  if (user) {
    if (route === "POST /api/site") { const made = await addSite(all, user, (await body() as { address?: unknown } | null)?.address, now); return json(made, "error" in made ? 400 : 200); }
    if (route === "DELETE /api/site") { await removeSite(env.DB, user); return json({ ok: true }); }
    if (route === "DELETE /api/account") { await removeUser(env.DB, user); return json({ ok: true }, 200, { "set-cookie": clearCookie }); }
  } else {
    if (route === "GET /api/people") return json(await people(env.DB));
    if (route === "DELETE /api/people") { const who = url.searchParams.get("id"); if (who) await removeUser(env.DB, who); return json({ ok: true }); }
  }
  if (route === "GET /api/google/start") {
    if (!googleReady(env)) return go(url.origin + "/#search");
    const purpose = url.searchParams.get("for") === "history" ? "history" : "search", t = await ticket(secret, `${purpose}-${user}`, now); return go(googleAddress(env, url.origin, t.state, purpose), t.cookie);
  }
  // Alerts on this phone or laptop, for all of the account's sites at once.
  if (route === "GET /api/push") return json({ key: (await pushKeys(env.DB)).public });
  if (route === "GET /api/push/latest") return json((await env.DB.prepare("SELECT id, title, detail, at FROM alerts WHERE site_id IN (SELECT value FROM json_each(?1)) AND at > ?2 AND at = (SELECT max(at) FROM alerts WHERE site_id IN (SELECT value FROM json_each(?1))) LIMIT 5").bind(JSON.stringify(Object.keys(env.SITES)), now - 2 * 3_600_000).all()).results);
  if (route === "POST /api/push" || route === "DELETE /api/push") {
    const endpoint = (await body() as { endpoint?: unknown } | null)?.endpoint;
    if (request.method === "DELETE") { if (typeof endpoint === "string") await removeDevice(env.DB, endpoint, user); return json({ ok: true }); }
    const made = await addDevice(env.DB, endpoint, now, user); if ("error" in made) return json(made, 400);
    // The first message proves the whole route works.
    return await wake(env.DB, now, endpoint as string) ? json(made) : json({ error: "push_failed" }, 502);
  }
  // Everything below is about one site. Changes need the cookie too, and it is SameSite=Strict, so another site can't trigger them.
  const site = url.searchParams.get("site") || "";
  if (!Object.hasOwn(env.SITES, site)) return json({ error: "unknown_site" }, 404);
  const ids = withParts(env.SITES, site), offset = Number(url.searchParams.get("offset") || 0), id = url.searchParams.get("id") || "";
  if (route === "GET /api/live") return json(await live(env.DB, ids, now));
  if (route === "GET /api/alerts") return json(await alerts(env.DB, ids));
  if (route === "GET /api/shares") return json((await env.DB.prepare("SELECT digest AS id, name, created FROM shares WHERE site_id = ? ORDER BY created DESC").bind(site).all()).results);
  if (route === "GET /api/notes") return json(await notes(env.DB, site));
  if (route === "DELETE /api/notes") { await env.DB.prepare("DELETE FROM notes WHERE site_id = ? AND id = ?").bind(site, id).run(); return json({ ok: true }); }
  if (route === "DELETE /api/shares") { await env.DB.prepare("DELETE FROM shares WHERE site_id = ? AND digest = ?").bind(site, id).run(); return json({ ok: true }); }
  if (route === "DELETE /api/posts") { await env.DB.prepare("DELETE FROM posts WHERE site_id = ? AND id = ?").bind(site, id).run(); return json({ ok: true }); }
  if (route === "POST /api/posts") { const made = await addPost(env.DB, env.SITES, ids, await body(), now); return json(made, "error" in made ? 400 : 200); }
  if (route === "DELETE /api/goals") { await env.DB.prepare("DELETE FROM goals WHERE site_id = ? AND id = ?").bind(site, id).run(); return json({ ok: true }); }
  if (route === "POST /api/goals" || route === "POST /api/shares" || route === "POST /api/notes") {
    const given = await body(), made = route === "POST /api/goals" ? await addGoal(env.DB, site, given) : route === "POST /api/notes" ? await addNote(env.DB, site, given) : await addShare(env.DB, site, given, now);
    return "error" in made ? json(made, 400) : json(made);
  }
  // History from Google Analytics comes in small steps, because one request may only do so much.
  if (route === "GET /api/history") return json(await importState(env, secret, env.SITES, ids, user, now));
  if (route === "DELETE /api/history") { await forgetImport(env.DB, ids); return json({ ok: true }); }
  if (route === "POST /api/history") {
    const b = (await body() ?? {}) as { step?: unknown; of?: unknown; property?: unknown; month?: unknown; part?: unknown }, own = Number(env.TIME_OFFSET ?? 0);
    // The connection is only for the import, so it goes once that is done.
    if (b.step === "finish") { await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind("ga:" + user).run(); return json({ ok: true }); }
    if (typeof b.of !== "string" || !ids.includes(b.of) || typeof b.property !== "string" || !/^properties\/\d{1,20}$/.test(b.property)) return json({ error: "bad_import" }, 400);
    const access = await openBox(env, secret, "ga:" + user); if (!access) return json({ error: "import_ended" }, 409);
    const got = b.step === "month" && typeof b.month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(b.month) ? await importMonth(env, access, b.of, env.SITES[b.of]!, b.property, b.month, own, now)
      : b.step === "stories" && Number.isInteger(b.part) && (b.part as number) >= 0 && (b.part as number) < 5 ? await importStories(env, access, b.of, env.SITES[b.of]!, b.property, b.part as number, own, now) : null;
    return got === null ? json({ error: "bad_import" }, 400) : got === undefined ? json({ error: "import_failed" }, 502) : json({ n: got });
  }
  const what = url.pathname.slice(5);
  if (request.method === "GET" && ["report", "insights", "games", "goals", "page", "bots", "stories", "search", "posts"].includes(what)) {
    const made = await figures(env, secret, user, site, what, { period: asked(url), offset, name: url.searchParams.get("name") || "", fresh: (request.headers.get("cache-control") ?? "").includes("no-cache") }, now);
    return made === undefined ? json({ error: "bad_range" }, 400) : made === null ? json({ error: "resting" }, 503) : json(made, (made as { error?: string }).error ? 404 : 200);
  }
  return json({ error: "not_found" }, 404);
}
/** `days` is what dashboards opened before the last update still send. */
const asked = (url: URL) => url.searchParams.get("period") ?? url.searchParams.get("days") ?? "";
const periodOf = (url: URL, offset: number, env: Env, now: number, long: boolean) => readPeriod(asked(url), offset, Number(env.TIME_OFFSET ?? 0), now, long);
export default {
  async fetch(request: Request, own: Env): Promise<Response> {
    const origin = request.headers.get("origin") || ""; const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return api(request, own, url);
    if (/^\/(mcp$|oauth\/|\.well-known\/oauth-)/.test(url.pathname)) return assistants(request, own, url);
    // The owner's sites are known without a lookup.
    const guest = !!origin && !isAllowed(origin, own) && !!own.DB, env = guest ? await withPeople(own, Date.now()) : own; const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true, service: "klixbait-ingest", version: 1 });
    if (url.pathname !== "/v1/collect" || request.method !== "POST") return json({ error: "Not found" }, 404, cors);
    // The tracker sends text/plain (no CORS preflight, works with sendBeacon); the body is still JSON.
    const type = request.headers.get("content-type") || "";
    if (!type.includes("application/json") && !type.includes("text/plain")) return json({ error: "Expected JSON" }, 415, cors);
    if (!origin) return json({ error: "Origin required" }, 403, cors);
    if (!isAllowed(origin, env)) return json({ error: "Origin not allowed" }, 403, cors);
    // The database's daily allowance is shared, so one busy guest site can't use up everyone's.
    if (guest && env.GUEST_LIMIT && !(await env.GUEST_LIMIT.limit({ key: origin })).success) return json({ error: "Too many requests" }, 429, cors);
    let raw: string; try { raw = await request.text(); } catch { return json({ error: "Invalid request body" }, 400, cors); }
    if (new TextEncoder().encode(raw).byteLength > 48_000) return json({ error: "Payload too large" }, 413, cors);
    let body: { events?: unknown[]; leave?: unknown; alive?: unknown }; try { body = JSON.parse(raw) as typeof body; if (!body) throw 0; } catch { return json({ error: "Invalid JSON" }, 400, cors); }
    const ua = request.headers.get("user-agent") || "", now = Date.now();
    if (body.leave !== undefined && body.events === undefined) {
      if (!validLeave(body.leave, origin, env.SITES)) return json({ error: "Invalid event schema, site or page origin" }, 400, cors);
      if (isBot(ua) || !env.DB) return json({ accepted: 0 }, 202, cors);
      // How far someone read is worth one try, not a queue message.
      try { await writeLeave(env.DB, body.leave, origin, context(ua).device, env.SITES, now); } catch (error) { console.error("kliqbaits: leave not stored", error); return json({ accepted: 0 }, 202, cors); }
      return json({ accepted: 1 }, 202, cors);
    }
    if (body.alive !== undefined && body.events === undefined) {
      if (!validAlive(body.alive, origin, env.SITES)) return json({ error: "Invalid event schema, site or page origin" }, 400, cors);
      if (!isBot(ua) && env.DB) try { await clear(env.DB, body.alive); } catch (error) { console.error("kliqbaits: sign of life not stored", error); }
      return json({ accepted: 1 }, 202, cors);
    }
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 20) return json({ error: "Expected 1–20 events" }, 400, cors);
    if (!body.events.every(event => validEvent(event, origin, env.SITES))) return json({ error: "Invalid event schema, site or page origin" }, 400, cors);
    if (isBot(ua)) return json({ accepted: 0 }, 202, cors);
    const cf = request.cf as Record<string, unknown> | undefined, seen = context(ua, cf);
    // Copy known fields only: anything extra in the browser's JSON must not reach the derived columns.
    const messages: EventMessage[] = body.events.map(({ v, id, site, type, name, session, ts, url, path, referrer, title, properties, by, back, post }) =>
      ({ v, id, site, type, name, session, ts, url, path, referrer, title, properties, ...sourceOf(url, referrer, origin), ...(post && { campaign: post }), ...seen, receivedAt: now, origin, bot: verdict(by, cf?.asOrganization), back }));
    // Straight to the database: the free plan allows about 3,300 queue messages a day, but far more rows.
    // The queue is the safety net, and both paths ignore an event that is already stored.
    if (env.DB) try { await writeEvents(env.DB, messages); return json({ accepted: messages.length }, 202, cors); } catch (error) { console.error("kliqbaits: direct write failed, using the queue", error); }
    try { await env.EVENTS_QUEUE.send({ schemaVersion: 1, events: messages }); }
    catch { return json({ error: "Temporarily unable to accept events" }, 503, cors); }
    return json({ accepted: messages.length }, 202, cors);
  },
  async scheduled(event: ScheduledController, own: Env): Promise<void> {
    const { owners } = await userSites(own, event.scheduledTime), env = await withPeople(own, event.scheduledTime);
    // The clean-up comes first, so a failing check can never keep city data longer than promised.
    await forgetPlaces(env.DB, Object.keys(env.SITES), event.scheduledTime);
    if (new Date(event.scheduledTime).getUTCHours() === 3) await forgetReads(env.DB, event.scheduledTime);
    await settle(env.DB, Object.keys(env.SITES), event.scheduledTime);
    await rollUp(env.DB, Object.keys(env.SITES), Number(env.TIME_OFFSET ?? 0), event.scheduledTime);
    const awake = new Set<string>();
    for (const [id, s] of Object.entries(env.SITES)) if (isWhole(s)) {
      const owner = owners.get(id) ?? "";
      // ALERT_URL is the owner's own channel.
      if ((await check(owner ? { DB: env.DB, SITES: env.SITES } : env, withParts(env.SITES, id), event.scheduledTime, Number(env.TIME_OFFSET ?? 0))).length) awake.add(owner);
    }
    for (const owner of awake) await wake(env.DB, event.scheduledTime, undefined, owner);
  },
  queue: (batch: MessageBatch<EventBatchMessage>, env: Env) => consume(batch, env),
};

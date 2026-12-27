import { checkPassword, clearCookie, ready, sessionCookie, signedIn } from "./auth.ts";
import { consume } from "./consume.ts";
import { context, isBot, sourceOf, type Context, type Source } from "./context.ts";
import { forgetPlaces, live, RANGES, report } from "./report.ts";
export interface Env { EVENTS_QUEUE: Queue<EventBatchMessage>; DB: D1Database; ASSETS?: Fetcher; LOGIN_LIMIT?: RateLimit; DASHBOARD_PASSWORD?: string; SITES: Record<string, Site> }
/** The one origin that may send events for a site id. With `part_of`, its traffic is reported inside that other site. */
export type Site = string | { origin: string; part_of: string };
const originOf = (s: Site) => typeof s === "string" ? s : s.origin;
/** The site itself first, then the ones reported inside it. */
const withParts = (sites: Env["SITES"], id: string) => [id, ...Object.keys(sites).filter(k => { const s = sites[k]!; return typeof s !== "string" && s.part_of === id; })];
type EventMessage = { v: 1; id: string; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean>; receivedAt: number; origin: string } & Context & Source;
export type EventBatchMessage = { schemaVersion: 1; events: EventMessage[] };
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const isAllowed = (origin: string, env: Env) => Object.values(env.SITES).some(s => originOf(s) === origin);
function corsHeaders(origin: string, env: Env): HeadersInit {
  return { "access-control-allow-origin": isAllowed(origin, env) ? origin : "null", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" };
}
type BrowserEvent = Pick<EventMessage, "v" | "id" | "site" | "type" | "name" | "session" | "ts" | "url" | "path" | "referrer" | "title" | "properties">;
function validEvent(value: unknown, requestOrigin: string, sites: Env["SITES"]): value is BrowserEvent {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  if (!(e.v === 1 && typeof e.id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(e.id) && typeof e.site === "string" && Object.hasOwn(sites, e.site) && originOf(sites[e.site]!) === requestOrigin &&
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
/** Private dashboard API. Everything except signing in needs the session cookie. */
async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const secret = env.DASHBOARD_PASSWORD, now = Date.now(), route = request.method + " " + url.pathname;
  if (!ready(secret)) return json({ error: "not_configured" }, 503);
  if (route === "POST /api/login") {
    if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" })).success) return json({ error: "too_many" }, 429);
    const body = await request.json().catch(() => null) as { password?: unknown } | null;
    if (!await checkPassword(secret, body?.password)) return json({ error: "wrong_password" }, 401);
    return json({ ok: true }, 200, { "set-cookie": await sessionCookie(secret, now) });
  }
  if (route === "POST /api/logout") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (!await signedIn(secret, request.headers.get("cookie"), now)) return json({ error: "signed_out" }, 401);
  if (route === "GET /api/sites") return json(Object.entries(env.SITES).filter(([, s]) => typeof s === "string").map(([id, s]) => ({ id, name: new URL(originOf(s)).host })));
  const site = url.searchParams.get("site") || "";
  if (!Object.hasOwn(env.SITES, site)) return json({ error: "unknown_site" }, 404);
  if (route === "GET /api/live") return json(await live(env.DB, withParts(env.SITES, site), now));
  if (route === "GET /api/report") {
    const days = Number(url.searchParams.get("days")), offset = Number(url.searchParams.get("offset") || 0);
    if (!RANGES.includes(days) || !Number.isInteger(offset) || Math.abs(offset) > 840) return json({ error: "bad_range" }, 400);
    return json(await report(env.DB, withParts(env.SITES, site), days, offset, now));
  }
  return json({ error: "not_found" }, 404);
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || ""; const cors = corsHeaders(origin, env); const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true, service: "klixbait-ingest", version: 1 });
    if (url.pathname.startsWith("/api/")) return api(request, env, url);
    if (url.pathname !== "/v1/collect" || request.method !== "POST") return json({ error: "Not found" }, 404, cors);
    // The tracker sends text/plain (no CORS preflight, works with sendBeacon); the body is still JSON.
    const type = request.headers.get("content-type") || "";
    if (!type.includes("application/json") && !type.includes("text/plain")) return json({ error: "Expected JSON" }, 415, cors);
    if (!origin) return json({ error: "Origin required" }, 403, cors);
    if (!isAllowed(origin, env)) return json({ error: "Origin not allowed" }, 403, cors);
    let raw: string; try { raw = await request.text(); } catch { return json({ error: "Invalid request body" }, 400, cors); }
    if (new TextEncoder().encode(raw).byteLength > 48_000) return json({ error: "Payload too large" }, 413, cors);
    let body: { events?: unknown[] }; try { body = JSON.parse(raw) as { events?: unknown[] }; } catch { return json({ error: "Invalid JSON" }, 400, cors); }
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 20) return json({ error: "Expected 1–20 events" }, 400, cors);
    if (!body.events.every(event => validEvent(event, origin, env.SITES))) return json({ error: "Invalid event schema, site or page origin" }, 400, cors);
    const ua = request.headers.get("user-agent") || "";
    if (isBot(ua)) return json({ accepted: 0 }, 202, cors);
    const now = Date.now(); const seen = context(ua, request.cf as Record<string, unknown> | undefined);
    // Copy known fields only: anything extra in the browser's JSON must not reach the derived columns.
    const messages: EventMessage[] = body.events.map(({ v, id, site, type, name, session, ts, url, path, referrer, title, properties }) =>
      ({ v, id, site, type, name, session, ts, url, path, referrer, title, properties, ...sourceOf(url, referrer, origin), ...seen, receivedAt: now, origin }));
    // One Queue message per HTTP batch keeps Queue operation costs low.
    // The processor must unpack events and handle each event idempotently.
    try { await env.EVENTS_QUEUE.send({ schemaVersion: 1, events: messages }); }
    catch { return json({ error: "Temporarily unable to accept events" }, 503, cors); }
    return json({ accepted: messages.length }, 202, cors);
  },
  scheduled: (_: ScheduledController, env: Env) => forgetPlaces(env.DB, Object.keys(env.SITES), Date.now()),
  queue: (batch: MessageBatch<EventBatchMessage>, env: Env) => consume(batch, env),
};

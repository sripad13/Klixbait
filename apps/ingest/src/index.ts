import { consume } from "./consume.ts";
export interface Env { EVENTS_QUEUE: Queue<EventBatchMessage>; DB: D1Database; ALLOWED_ORIGINS?: string }
type EventMessage = { v: 1; id: string; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean>; receivedAt: number; origin: string; userAgent: string };
export type EventBatchMessage = { schemaVersion: 1; events: EventMessage[] };
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
function isAllowed(origin: string, env: Env): boolean {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  return allowed.includes("*") || allowed.includes(origin);
}
function corsHeaders(origin: string, env: Env): HeadersInit {
  return { "access-control-allow-origin": isAllowed(origin, env) ? origin : "null", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" };
}
function validEvent(value: unknown, requestOrigin: string): value is Omit<EventMessage, "receivedAt" | "origin" | "userAgent"> {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  if (!(e.v === 1 && typeof e.id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(e.id) && typeof e.site === "string" && /^[a-zA-Z0-9_-]{6,80}$/.test(e.site) &&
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
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || ""; const cors = corsHeaders(origin, env); const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true, service: "klixbait-ingest", version: 1 });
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
    if (!body.events.every(event => validEvent(event, origin))) return json({ error: "Invalid event schema or page origin" }, 400, cors);
    const now = Date.now(); const userAgent = (request.headers.get("user-agent") || "").slice(0, 500);
    const messages: EventMessage[] = body.events.map(event => ({ ...event, receivedAt: now, origin, userAgent }));
    // One Queue message per HTTP batch keeps Queue operation costs low.
    // The processor must unpack events and handle each event idempotently.
    try { await env.EVENTS_QUEUE.send({ schemaVersion: 1, events: messages }); }
    catch { return json({ error: "Temporarily unable to accept events" }, 503, cors); }
    return json({ accepted: messages.length }, 202, cors);
  },
  queue: (batch: MessageBatch<EventBatchMessage>, env: Env) => consume(batch, env),
};

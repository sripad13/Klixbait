export interface Env { EVENTS_QUEUE: Queue<EventMessage>; ALLOWED_ORIGINS?: string }
type EventMessage = { v: 1; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean>; receivedAt: number; origin: string; userAgent: string };
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
function corsHeaders(origin: string, env: Env): HeadersInit {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  return { "access-control-allow-origin": allowed.includes("*") || allowed.includes(origin) ? origin : "null", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" };
}
function validEvent(value: unknown): value is Omit<EventMessage, "receivedAt" | "origin" | "userAgent"> {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return e.v === 1 && typeof e.site === "string" && /^[a-zA-Z0-9_-]{6,80}$/.test(e.site) && (e.type === "pageview" || e.type === "custom") && typeof e.name === "string" && e.name.length > 0 && e.name.length <= 80 && typeof e.session === "string" && e.session.length <= 100 && typeof e.ts === "number" && Number.isFinite(e.ts) && typeof e.url === "string" && e.url.length <= 2048 && typeof e.path === "string" && e.path.length <= 1024;
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || ""; const cors = corsHeaders(origin, env); const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true, service: "klixbait-ingest", version: 1 });
    if (url.pathname !== "/v1/collect" || request.method !== "POST") return json({ error: "Not found" }, 404, cors);
    if (!request.headers.get("content-type")?.includes("application/json")) return json({ error: "Expected JSON" }, 415, cors);
    const length = Number(request.headers.get("content-length") || 0); if (length > 48_000) return json({ error: "Payload too large" }, 413, cors);
    if (!origin) return json({ error: "Origin required" }, 403, cors);
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    if (!allowed.includes("*") && !allowed.includes(origin)) return json({ error: "Origin not allowed" }, 403, cors);
    let body: { events?: unknown[] }; try { body = await request.json() as { events?: unknown[] }; } catch { return json({ error: "Invalid JSON" }, 400, cors); }
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 20) return json({ error: "Expected 1–20 events" }, 400, cors);
    if (!body.events.every(validEvent)) return json({ error: "Invalid event schema" }, 400, cors);
    const now = Date.now(); const userAgent = (request.headers.get("user-agent") || "").slice(0, 500);
    const messages = body.events.map(event => ({ ...event, receivedAt: now, origin, userAgent }));
    try { await env.EVENTS_QUEUE.sendBatch(messages.map(body => ({ body }))); }
    catch { return json({ error: "Temporarily unable to accept events" }, 503, cors); }
    return json({ accepted: messages.length }, 202, cors);
  }
};

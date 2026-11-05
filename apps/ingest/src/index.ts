export interface Env {
  EVENTS_QUEUE: Queue<EventBatchMessage>;
  ALLOWED_ORIGINS?: string;
  CLICKHOUSE_URL: string;
  CLICKHOUSE_USER: string;
  CLICKHOUSE_PASSWORD: string;
  CLICKHOUSE_DATABASE?: string;
}
type EventMessage = {
  eventId: string; v: 1; site: string; type: "pageview" | "custom"; name: string;
  session: string; ts: number; url: string; path: string; referrer?: string; title?: string;
  properties?: Record<string, string | number | boolean>; receivedAt: number; origin: string; userAgent: string;
};
type EventBatchMessage = { schemaVersion: 1; events: EventMessage[] };
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
function corsHeaders(origin: string, env: Env): HeadersInit {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  return { "access-control-allow-origin": allowed.includes("*") || allowed.includes(origin) ? origin : "null", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" };
}
function validEvent(value: unknown, requestOrigin: string): value is Omit<EventMessage, "eventId" | "receivedAt" | "origin" | "userAgent"> {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  if (!(e.v === 1 && typeof e.site === "string" && /^[a-zA-Z0-9_-]{6,80}$/.test(e.site) &&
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
function isEventBatch(value: unknown): value is EventBatchMessage {
  if (!value || typeof value !== "object") return false;
  const batch = value as Record<string, unknown>;
  return batch.schemaVersion === 1 && Array.isArray(batch.events) && batch.events.length > 0 &&
    batch.events.length <= 20 && batch.events.every(event => {
      if (!event || typeof event !== "object") return false;
      const e = event as Record<string, unknown>;
      return typeof e.eventId === "string" && e.eventId.length <= 80 &&
        e.v === 1 && typeof e.site === "string" && typeof e.type === "string" &&
        typeof e.name === "string" && typeof e.session === "string" && typeof e.ts === "number" &&
        typeof e.url === "string" && typeof e.path === "string" &&
        typeof e.receivedAt === "number" && typeof e.origin === "string" && typeof e.userAgent === "string";
    });
}
function toRow(event: EventMessage) {
  return {
    event_id: event.eventId, site_id: event.site, event_type: event.type, event_name: event.name,
    session_id: event.session, event_time: new Date(event.ts).toISOString(),
    received_at: new Date(event.receivedAt).toISOString(), origin: event.origin,
    user_agent: event.userAgent, url: event.url, path: event.path,
    referrer: event.referrer || "", title: event.title || "",
    properties: JSON.stringify(event.properties || {})
  };
}
async function insertEvents(events: EventMessage[], env: Env): Promise<void> {
  if (!events.length) return;
  const database = env.CLICKHOUSE_DATABASE || "klixbait";
  if (!/^[a-zA-Z0-9_]+$/.test(database)) throw new Error("Invalid ClickHouse database name");
  const endpoint = new URL(env.CLICKHOUSE_URL);
  if (endpoint.protocol !== "https:") throw new Error("ClickHouse endpoint must use HTTPS");
  endpoint.pathname = "/";
  endpoint.search = "";
  endpoint.searchParams.set("query", `INSERT INTO ${database}.events FORMAT JSONEachRow`);
  const payload = events.map(event => JSON.stringify(toRow(event))).join("\\n") + "\\n";
  const auth = btoa(`${env.CLICKHOUSE_USER}:${env.CLICKHOUSE_PASSWORD}`);
  const response = await fetch(endpoint.toString(), {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "text/plain; charset=utf-8" },
    body: payload
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`ClickHouse insert failed (${response.status}): ${detail}`);
  }
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin") || ""; const cors = corsHeaders(origin, env); const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true, service: "klixbait-ingest", version: 1 });
    if (url.pathname !== "/v1/collect" || request.method !== "POST") return json({ error: "Not found" }, 404, cors);
    if (!request.headers.get("content-type")?.includes("application/json")) return json({ error: "Expected JSON" }, 415, cors);
    if (!origin) return json({ error: "Origin required" }, 403, cors);
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    if (!allowed.includes("*") && !allowed.includes(origin)) return json({ error: "Origin not allowed" }, 403, cors);
    let raw: string; try { raw = await request.text(); } catch { return json({ error: "Invalid request body" }, 400, cors); }
    if (new TextEncoder().encode(raw).byteLength > 48_000) return json({ error: "Payload too large" }, 413, cors);
    let body: { events?: unknown[] }; try { body = JSON.parse(raw) as { events?: unknown[] }; } catch { return json({ error: "Invalid JSON" }, 400, cors); }
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 20) return json({ error: "Expected 1–20 events" }, 400, cors);
    if (!body.events.every(event => validEvent(event, origin))) return json({ error: "Invalid event schema or page origin" }, 400, cors);
    const now = Date.now(); const userAgent = (request.headers.get("user-agent") || "").slice(0, 500);
    const messages: EventMessage[] = body.events.map(event => ({ ...event, eventId: crypto.randomUUID(), receivedAt: now, origin, userAgent }));
    try { await env.EVENTS_QUEUE.send({ schemaVersion: 1, events: messages }); }
    catch { return json({ error: "Temporarily unable to accept events" }, 503, cors); }
    return json({ accepted: messages.length }, 202, cors);
  },
  async queue(batch: MessageBatch<EventBatchMessage>, env: Env): Promise<void> {
    const acceptedMessages: Message<EventBatchMessage>[] = [];
    const events: EventMessage[] = [];
    for (const message of batch.messages) {
      if (!isEventBatch(message.body)) { message.retry({ delaySeconds: 30 }); continue; }
      acceptedMessages.push(message);
      events.push(...message.body.events);
    }
    if (!events.length) return;
    try {
      await insertEvents(events, env);
      for (const message of acceptedMessages) message.ack();
    } catch (error) {
      console.error("ClickHouse batch insert failed; retrying Queue messages", error);
      for (const message of acceptedMessages) message.retry({ delaySeconds: 30 });
    }
  }
};

import type { EventBatchMessage } from "./index.ts";

const INSERT = `INSERT OR IGNORE INTO events
  (site_id, event_id, schema_version, event_type, event_name, session_id, client_ts, received_at,
   url, path, page_title, referrer, origin, user_agent, properties,
   source, source_kind, campaign, device, browser, country, city, lat, lng, tz)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/**
 * Queue consumer: one queue message holds one validated HTTP batch (1-20 events).
 * Each message is written in one D1 transaction. Delivery is at-least-once, so a
 * redelivered message hits the (site_id, event_id) key and is ignored.
 * A message that keeps failing goes to the dead-letter queue after max_retries.
 */
export async function consume(batch: MessageBatch<EventBatchMessage>, env: { DB: D1Database }): Promise<void> {
  const stmt = env.DB.prepare(INSERT);
  for (const msg of batch.messages) {
    const events = msg.body?.schemaVersion === 1 ? msg.body.events : undefined;
    if (!Array.isArray(events) || events.length === 0) {
      console.error("kliqbaits: unknown message shape, retrying towards the dead-letter queue", msg.id);
      msg.retry(); continue;
    }
    try {
      await env.DB.batch(events.map(e => stmt.bind(
        e.site, e.id, e.v, e.type, e.name, e.session, Math.round(e.ts), e.receivedAt,
        e.url, e.path, e.title ?? null, e.referrer ?? null, e.origin,
        e.properties ? JSON.stringify(e.properties) : null,
        e.source ?? null, e.kind ?? null, e.campaign ?? null, e.device ?? null, e.browser ?? null,
        e.country ?? null, e.city ?? null, e.lat ?? null, e.lng ?? null, e.tz ?? null,
      )));
      msg.ack();
    } catch (error) {
      console.error("kliqbaits: D1 write failed, will retry", msg.id, error);
      msg.retry({ delaySeconds: 30 });
    }
  }
}

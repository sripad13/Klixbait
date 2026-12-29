import { writeEvents } from "./write.ts";
import type { EventBatchMessage } from "./index.ts";

/**
 * Queue consumer: one queue message holds one validated HTTP batch (1-20 events).
 * Each message is written in one D1 transaction. Delivery is at-least-once, so a
 * redelivered message hits the (site_id, event_id) key and is ignored.
 * A message that keeps failing goes to the dead-letter queue after max_retries.
 */
export async function consume(batch: MessageBatch<EventBatchMessage>, env: { DB: D1Database }): Promise<void> {
  for (const msg of batch.messages) {
    const events = msg.body?.schemaVersion === 1 ? msg.body.events : undefined;
    if (!Array.isArray(events) || events.length === 0) {
      console.error("kliqbaits: unknown message shape, retrying towards the dead-letter queue", msg.id);
      msg.retry(); continue;
    }
    try {
      await writeEvents(env.DB, events);
      msg.ack();
    } catch (error) {
      console.error("kliqbaits: D1 write failed, will retry", msg.id, error);
      // Past the free plan's daily allowance nothing can be written until midnight UTC. The visits wait here until then.
      const now = Date.now(), midnight = Math.ceil(now / 86_400_000) * 86_400_000;
      msg.retry({ delaySeconds: /limit|exceed/i.test(String(error)) ? Math.round((midnight - now) / 1000) + 300 + Math.floor(Math.random() * 600) : 30 });
    }
  }
}

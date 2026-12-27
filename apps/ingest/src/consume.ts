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
      msg.retry({ delaySeconds: 30 });
    }
  }
}

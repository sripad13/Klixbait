# ClickHouse event storage

The ingestion Worker adds a server-generated `event_id` before enqueueing. The ID remains stable across Queue retries. The Queue consumer writes each batch to ClickHouse using HTTPS and acknowledges messages only after a successful insert. Failed inserts are retried; after five attempts Cloudflare routes the message to `klixbait-events-dlq`.

Run [clickhouse-schema.sql](./clickhouse-schema.sql) once in the ClickHouse SQL console before enabling the consumer.

Required Worker secrets:
- `CLICKHOUSE_URL`: HTTPS endpoint shown by ClickHouse Connect (include port 8443 if shown).
- `CLICKHOUSE_USER`: dedicated ClickHouse database user.
- `CLICKHOUSE_PASSWORD`: password for that user.

Optional Worker variable:
- `CLICKHOUSE_DATABASE`: defaults to `klixbait`.

The consumer uses `ReplacingMergeTree` keyed by event ID. Duplicate deliveries are reconciled during background merges; use `FINAL` or an explicit deduplication query for correctness-sensitive reads. This is at-least-once ingestion, not a strict exactly-once guarantee.

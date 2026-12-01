-- Kliqbaits ClickHouse schema draft. Do not execute until ingestion envelope/processor are aligned.
-- Event deduplication is query-time/merge-time best-effort with ReplacingMergeTree;
-- ingestion must still preserve stable event IDs and consumers must be idempotent.

CREATE DATABASE IF NOT EXISTS kliqbaits;

CREATE TABLE IF NOT EXISTS kliqbaits.events
(
    site_id String,
    event_id String,
    schema_version UInt16,
    event_type LowCardinality(String),
    event_name LowCardinality(String),
    session_id String,
    visitor_id Nullable(String),
    client_ts DateTime64(3, 'UTC'),
    received_at DateTime64(3, 'UTC'),
    url String,
    path String,
    page_title Nullable(String),
    referrer Nullable(String),
    origin String,
    user_agent String,
    properties String,
    ingestion_version UInt64 DEFAULT toUnixTimestamp64Milli(now64(3))
)
ENGINE = ReplacingMergeTree(ingestion_version)
PARTITION BY toYYYYMM(received_at)
ORDER BY (site_id, event_id, received_at)
TTL received_at + INTERVAL 13 MONTH
SETTINGS index_granularity = 8192;

-- Example event-level deduplicated read (FINAL is expensive; use carefully):
-- SELECT * FROM kliqbaits.events FINAL WHERE site_id = 'SITE_ID' AND received_at >= ...

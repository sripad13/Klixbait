-- Run this once in the ClickHouse SQL console after creating the service.
CREATE DATABASE IF NOT EXISTS klixbait;

CREATE TABLE IF NOT EXISTS klixbait.events
(
  event_id String,
  site_id String,
  event_type LowCardinality(String),
  event_name String,
  session_id String,
  event_time DateTime64(3, 'UTC'),
  received_at DateTime64(3, 'UTC'),
  origin String,
  user_agent String,
  url String,
  path String,
  referrer String,
  title String,
  properties String
)
ENGINE = ReplacingMergeTree(received_at)
PARTITION BY toYYYYMM(event_time)
ORDER BY (site_id, toDate(event_time), event_id)
TTL event_time + INTERVAL 13 MONTH DELETE;

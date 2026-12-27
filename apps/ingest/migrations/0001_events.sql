-- Browser events, one row per event. Stepping stone until ClickHouse (see docs/architecture.md).
-- The primary key makes queue retries harmless: the consumer uses INSERT OR IGNORE.
CREATE TABLE events (
  site_id        TEXT    NOT NULL,
  event_id       TEXT    NOT NULL,
  schema_version INTEGER NOT NULL,
  event_type     TEXT    NOT NULL,
  event_name     TEXT    NOT NULL,
  session_id     TEXT    NOT NULL,
  client_ts      INTEGER NOT NULL, -- epoch ms, from the browser (untrusted)
  received_at    INTEGER NOT NULL, -- epoch ms, set by the ingest Worker
  url            TEXT    NOT NULL,
  path           TEXT    NOT NULL,
  page_title     TEXT,
  referrer       TEXT,
  origin         TEXT    NOT NULL,
  user_agent     TEXT    NOT NULL,
  properties     TEXT,             -- JSON object or NULL
  PRIMARY KEY (site_id, event_id)
) WITHOUT ROWID;

CREATE INDEX events_site_received ON events (site_id, received_at);

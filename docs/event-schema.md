# Event schema v1

All events use the same envelope:
- `v`: schema version, currently 1.
- `site`: public site identifier.
- `type`: `pageview` or `custom`.
- `name`: event name.
- `session`: random session-scoped identifier.
- `ts`: client timestamp in epoch milliseconds.
- `url`, `path`: current page location.
- Optional `referrer`, `title`, `properties`.

The ingestion Worker adds `receivedAt`, `origin` and bounded `userAgent` metadata. Server-derived geo/device/browser enrichment belongs in the processor; do not trust client-supplied values for these fields.

Future schema additions require a versioned migration strategy. Event IDs and deduplication keys are required before production queue processing.

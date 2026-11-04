# Klixbait architecture

## Data flow
Browser SDK → Cloudflare ingestion Worker → Cloudflare Queue → event processor → ClickHouse. D1 stores sites, members, plans, goals and configuration only. R2 stores approved snapshots/exports/archives. Durable Objects provide live visitor fan-out; KV is a cache, not the source of truth.

## Services
- Dashboard: reports, realtime, goals and heatmaps.
- API: authenticated product API for site/configuration management.
- Ingestion: public, tightly validated event endpoint.
- Processor: queue consumer; enriches, deduplicates and writes events to ClickHouse.
- Realtime: Durable Object/WebSocket fan-out for active visitor activity.
- Tracker: dependency-free browser SDK, split into core and opt-in modules.

## Initial privacy model
- No cookies or fingerprinting in default mode.
- Session identifier is random and held in sessionStorage; fallback is page-lifetime memory.
- No cross-session visitor identity in default mode.
- Never capture input values, passwords, typed text, keystrokes or raw page content.
- Site allowlist and origin validation are required.
- Cookieless does not automatically mean consent-exempt; customers remain responsible for legal basis and consent configuration.

## Heatmaps
Click events should record normalised viewport coordinates, viewport/document dimensions, scroll offset, device class and stable page-layout version. Do not collect input contents or arbitrary DOM text. Scroll maps aggregate 25/50/75/90% reach and section visibility. Attention estimates must be labelled estimates, not eye tracking.

## Storage boundary
High-volume event data must not be written to D1. Use ClickHouse or another analytical column store. Queue delivery is at-least-once; downstream writes must be idempotent using event IDs.

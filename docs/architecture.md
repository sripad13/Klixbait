# Kliqbait architecture

## Data flow
Browser SDK → Cloudflare ingestion Worker → Cloudflare Queue → event processor → ClickHouse. D1 stores site configuration, membership, goals and product metadata. R2 stores approved snapshots/exports. Durable Objects support realtime fan-out.

## Product services
- Dashboard: reporting, visitor profiles, realtime, journeys, goals, revenue and heatmaps.
- Management API: authenticated configuration and reporting API.
- Ingestion: public, tightly validated event endpoint.
- Processor: Queue consumer; enriches, deduplicates and writes events to ClickHouse.
- Realtime: WebSocket fan-out for live activity.
- Tracker: dependency-free core plus optional modules.

## Visitor analytics requirements (design before production schema)
- Session-scoped identifier by default.
- Configurable pseudonymous visitor identifier for repeat-visit profiles, subject to site privacy/consent configuration.
- Visitor profile aggregates: first/last seen, visit/session count, pageviews, measured active time, interactions, conversions and optional revenue.
- Session timeline: ordered pageviews and events, source/UTM attribution, page-level active time and scroll depth.
- Identity reset and deletion controls; avoid collecting or exposing direct identifiers by default.
- Active time uses visibility and activity signals, heartbeat and idle detection; elapsed tab-open time is not equivalent to active engagement.

## Initial privacy model
- No fingerprinting.
- Never capture input values, passwords, typed text, keystrokes or raw page content.
- Site allowlist and origin validation are required.
- Cookieless does not automatically mean consent-exempt; customers remain responsible for legal basis and consent configuration.

## Heatmaps
Click events should record normalised coordinates, viewport/document dimensions, scroll offset, device class and page-layout version. Scroll maps aggregate depth/reach. Exclude sensitive elements and never collect arbitrary DOM text. Attention estimates must be labelled as estimates, not eye tracking.

## AI traffic
Classify observed AI referrals and known crawler user agents separately. A crawler visit alone cannot establish that a page was cited in an AI response.

## Storage boundary
High-volume event data belongs in ClickHouse, not D1. Queue delivery is at-least-once; event IDs and downstream deduplication are required.

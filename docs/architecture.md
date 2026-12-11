# Kliqbaits architecture

## Data flow
Browser SDK → Cloudflare ingestion Worker → Cloudflare Queue → event processor → ClickHouse.
Payment provider webhook → dedicated authenticated webhook Worker → signature verification/replay protection → commerce Queue → commerce processor → ClickHouse.
D1 stores site configuration, membership, integration configuration references, goals and product metadata. R2 stores approved exports/snapshots. Durable Objects support realtime fan-out.

## Product services
- Dashboard: reporting, visitor profiles, realtime, journeys, goals, revenue attribution and heatmaps.
- Management API: authenticated configuration and reporting API.
- Browser ingestion: public, tightly validated event endpoint.
- Payment webhook ingress: provider-specific signature verification, timestamp/replay protection, idempotency and strict payload allowlisting.
- Analytics processor: Queue consumer; enriches, deduplicates and writes browser events to ClickHouse.
- Commerce processor: normalizes authoritative payment lifecycle events, deduplicates provider retries and writes immutable commerce events to ClickHouse.
- Realtime: WebSocket fan-out for live activity.
- Tracker: dependency-free core plus optional modules.

## Visitor analytics requirements
- Session-scoped identifier by default.
- Configurable pseudonymous visitor identifier for repeat-visit profiles, subject to site privacy/consent configuration.
- Visitor profile aggregates: first/last seen, visit/session count, pageviews, measured active time, interactions, conversions and optional attributed revenue.
- Session timeline: ordered pageviews and events, source/UTM attribution, page-level active time and scroll depth.
- Identity reset and deletion controls; avoid collecting or exposing direct identifiers by default.
- Active time uses visibility and activity signals, heartbeat and idle detection; elapsed tab-open time is not equivalent to active engagement.

## Revenue attribution
- Browser checkout/purchase events are funnel diagnostics only; they are not authoritative proof of payment.
- Payment success, refunds, disputes and subscription lifecycle events come from verified server-side provider events.
- Pass a safe Kliqbaits checkout association key/session reference through provider metadata where supported; never join via billing email or other payment PII.
- Keep first-touch and last-non-direct attribution touchpoints independently.
- Report gross sales, discounts, tax, shipping, refunds, chargebacks and net revenue separately.
- Store original amount in integer minor units with ISO 4217 currency; convert for reporting only with a timestamped, disclosed FX rate.
- Provider + account + provider event ID is the webhook idempotency key. Handle retries and out-of-order delivery.
- Start with Stripe adapter, then Paddle. Keep provider-specific parsing behind a normalized commerce event interface.

## Initial privacy model
- No fingerprinting.
- Never capture input values, passwords, typed text, keystrokes, payment form values or raw page content.
- Site allowlist and origin validation are required.
- Cookieless does not automatically mean consent-exempt; customers remain responsible for legal basis and consent configuration.
- Do not store unrestricted raw webhook bodies, payment credentials or billing contact details in analytics storage.

## Heatmaps
Click events should record normalized coordinates, viewport/document dimensions, scroll offset, device class and page-layout version. Scroll maps aggregate depth/reach. Exclude sensitive elements and never collect arbitrary DOM text. Attention estimates must be labelled as estimates, not eye tracking.

## AI traffic
Classify observed AI referrals and known crawler user agents separately. A crawler visit alone cannot establish that a page was cited in an AI response.

## Storage boundary
High-volume browser and commerce event data belongs in ClickHouse, not D1. D1 stores configuration and integration metadata. Queue delivery is at-least-once; stable event IDs and downstream deduplication are required. Use separate queues or clearly isolated message types for browser analytics and commerce ingestion.

### Interim: browser events in D1 (decided 2026-12-11)
Until volume justifies ClickHouse (no free tier; Basic starts around $66/month), browser events are written to the D1 database `kliqbaits-events` (`apps/ingest/migrations`). This keeps the whole pipeline on the Workers Free plan for the first site.
- The queue consumer lives in the ingest Worker (`apps/ingest/src/consume.ts`) and writes each queue message in one transaction with `INSERT OR IGNORE` on `(site_id, event_id)`, so redeliveries are harmless. Failed messages retry 3 times, then go to `klixbait-events-dlq`.
- Columns match `infra/clickhouse/schema-draft.sql`, so moving means swapping the write in `consume.ts` and copying existing rows.
- Move to ClickHouse when any of these is near: D1 database size limit (500 MB Free / 10 GB Paid), 100,000 rows written per day on Free (each event writes about 2 rows), 10,000 Queue operations per day on Free (3 per HTTP batch), or more than a few sites.
- Commerce events stay out of D1; they wait for the ClickHouse move.

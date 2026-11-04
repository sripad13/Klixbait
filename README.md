# Klixbait

Privacy-first web analytics with live visitor activity and first-class click/scroll heatmaps.

> Status: early foundation — not production-ready. The browser SDK, validated ingestion endpoint and dashboard UI preview are committed. Queue processing, persistence, real data wiring, heatmaps and production hardening remain.

## Product principles
- Cookieless collection by default; no fingerprinting or persistent cross-session identity.
- Advanced tracking must be explicitly configured and consent-aware.
- Small, dependency-free browser tracker.
- Live analytics and click/scroll heatmaps as core product features.
- Never collect form values, passwords, keystrokes or raw page text.
- Separate customer metadata from high-volume event storage.

## Repository layout
- `apps/dashboard`: responsive React dashboard preview (currently sample data only).
- `apps/ingest`: Cloudflare Worker collection API.
- `packages/tracker`: lightweight browser SDK.
- `docs`: architecture, event schema, privacy and deployment notes.

## Current milestone
1. Define the event contract and SDK.
2. Validate and queue events at the Cloudflare edge.
3. Add a durable event processor and analytics store.
4. Build dashboard, realtime transport and heatmap capture/aggregation.
5. Add production hardening, consent controls, deletion/export and billing.

## Local development
Requires Node.js 20+ and pnpm.

```sh
corepack enable
pnpm install
pnpm --filter @klixbait/ingest dev
pnpm --filter @klixbait/tracker build
```

The ingestion Worker expects a Cloudflare Queue binding named `EVENTS_QUEUE`. Create the queue and configure the producer/consumer before deploying. See [deployment](docs/deployment.md).

## Install the tracker (after the ingest endpoint is deployed)
```html
<script
  defer
  src="https://cdn.example.com/klixbait.js"
  data-site="YOUR_SITE_ID"
  data-endpoint="https://ingest.example.com/v1/collect"
></script>
```

Do not add this to the test website until a real site ID and deployed ingestion endpoint exist. Keep the existing GA4 tag during validation.

## Security
Never commit API keys, Cloudflare tokens, private customer data or production secrets. Configure secrets through the Cloudflare dashboard or Wrangler secrets.

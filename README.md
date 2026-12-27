# Kliqbait

Privacy-first web analytics built for traffic, behaviour, conversions and the AI-driven web.

> Status: early foundation — not production-ready. The repository contains a lightweight browser SDK, a validated Cloudflare ingestion endpoint and a dashboard preview. Durable processing, analytics queries, visitor profiles, heatmaps and production hardening are still being built.

## Product principles
- Privacy-first collection, without fingerprinting.
- Configurable pseudonymous visitor identity, with a clear consent/privacy model.
- Lightweight tracker, with optional modules.
- Live analytics, individual visitor timelines and click/scroll heatmaps as core features.
- Never collect form values, passwords, typed text, keystrokes or raw page text.
- AI referral and crawler analytics, with evidence-based distinctions between visits and citations.
- Separate customer metadata from high-volume event storage.

## Product areas
Overview, Realtime, Traffic, Visitors, Heatmaps, Journeys, Goals & Funnels, Revenue, Audience, AI Insights and Settings.

## Repository layout
- `apps/dashboard`: React dashboard preview.
- `apps/ingest`: Cloudflare Worker collection API.
- `packages/tracker`: lightweight browser SDK.
- `docs`: architecture, event schema, privacy and deployment notes.

## Development
Requires Node.js 20+ and pnpm.

```sh
corepack enable
pnpm install
pnpm --filter @klixbait/ingest dev
pnpm --filter @klixbait/tracker build
```

The ingestion Worker uses a Cloudflare Queue binding named `EVENTS_QUEUE`. See [deployment](docs/deployment.md).

## Tracker installation
Do not install on production/test sites until site registration, data retention, consent/identity settings and the deployed endpoint are verified. Keep any existing analytics tag during validation.

## Security
Never commit API keys, Cloudflare tokens, private customer data or production secrets. Configure secrets through Cloudflare dashboard or Wrangler secrets.

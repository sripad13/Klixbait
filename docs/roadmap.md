# Kliqbaits Product & Build Roadmap

## Product goal
Privacy-first analytics that explains what visitors do, where they came from, what converts, and how AI-driven discovery contributes—without fingerprinting or invasive session replay.

## Product pillars
1. Reliable, privacy-aware web event collection.
2. Realtime and historical traffic analytics.
3. Pseudonymous visitor and session timelines.
4. Engagement measurement based on visible/active signals, not tab-open duration.
5. Click and scroll heatmaps without capturing page text or form data.
6. Funnels, goals and optional revenue attribution.
7. AI referral and known-crawler analytics, explicitly distinguishing visits from citations.
8. AI visibility monitoring (tracked questions, answer snapshots, brand/competitor mentions and citations) as a later module.
9. Read-only scoped API/MCP analytics access.

## Navigation proposal
### Analytics
Overview, Realtime, Traffic, Visitors, Journeys, Heatmaps, Goals & Funnels, Revenue, Audience.
### AI Intelligence
AI Traffic, AI Visibility, Questions, Sources, Crawlers.
### Growth Intelligence
Content Performance, Search Console, Competitors, SEO Audit, Alerts.
### Settings
Sites, Team/Access, Integrations, Privacy/Retention, API/MCP.

## Milestones

### M0 — Foundation verification (current)
- [ ] Fix CI and establish reproducible dependency installation.
- [ ] Validate tracker, ingestion Worker, dashboard build and types.
- [ ] Confirm Queue producer/consumer bindings and retry/DLQ configuration.
- [ ] Verify ClickHouse connectivity, credentials and schema.
- [ ] Validate one end-to-end synthetic event without deploying tracker to a live site.
- [ ] Document safe deployment and rollback steps.

### M1 — Durable event pipeline
- [ ] Versioned event envelope and stable event ID.
- [ ] Ingestion validation, size limits, site/origin allowlists and abuse controls.
- [ ] Queue retries, DLQ, replay procedure and idempotent processing.
- [ ] ClickHouse event store and deduplication strategy.
- [ ] Pipeline monitoring and health metrics.

### M2 — Core analytics
- [ ] Site onboarding and site ID management.
- [ ] Overview KPIs and date/time comparisons.
- [ ] Realtime visitors and activity.
- [ ] Traffic sources, referrers, UTMs, landing/exit pages.
- [ ] Page views and page-level engagement.
- [ ] Device/browser/OS aggregates with server-derived or validated enrichment.

### M3 — Visitor analytics & engagement
- [ ] Session-only mode default.
- [ ] Optional pseudonymous repeat-visitor ID under configurable consent/legal settings.
- [ ] Visitor profile summaries and session timelines.
- [ ] First/last seen, visits, pageviews, active-time segments and interactions.
- [ ] Visibility/activity heartbeat and idle detection.
- [ ] Identity reset, deletion and retention controls.

### M4 — Heatmaps
- [ ] Click map capture with normalized coordinates and safe descriptors.
- [ ] Scroll reach and section visibility.
- [ ] Layout/version handling.
- [ ] Device segmentation and exclusions.
- [ ] Heatmap aggregation and privacy-safe rendering.
- [ ] No session replay in the initial product.

### M5 — Goals, funnels & revenue
- [ ] Event-based goals.
- [ ] Multi-step funnels and drop-off.
- [ ] Outbound clicks and downloads.
- [ ] Ecommerce event support.
- [ ] Revenue attribution and attribution-window configuration.

### M6 — AI traffic intelligence
- [ ] AI referral source taxonomy.
- [ ] Known crawler classification separate from referral sessions.
- [ ] AI platform landing pages, engagement and conversions.
- [ ] Crawler visits by page and time.
- [ ] Clearly label that crawler visits do not prove AI citations.

### M7 — Integrations & intelligence
- [ ] Search Console integration.
- [ ] Alerts and anomaly/change detection.
- [ ] Competitor monitoring (opt-in and scoped).
- [ ] AI visibility tracking across user-defined questions and supported engines.
- [ ] Answer snapshots, source/citation links, brand and competitor mention tracking.
- [ ] Read-only, permission-scoped MCP.

### M8 — Production readiness
- [ ] Authentication, authorization and tenant isolation audit.
- [ ] Privacy settings, exclusions, consent integrations and retention.
- [ ] Data export and deletion.
- [ ] Rate limiting, abuse protection, observability and incident procedures.
- [ ] Billing/limits only after core usage and reliability are validated.

## Privacy and security rules
- No fingerprinting.
- Never collect keystrokes, typed text, form values, passwords or arbitrary page text.
- Mask/exclude sensitive DOM elements from interaction metadata.
- Keep direct identifiers out of default analytics.
- Treat client-provided geo/device metadata as untrusted.
- Cookieless does not automatically exempt a site from consent or legal requirements.
- Use tenant/site-scoped authorization, deletion and retention.
- Queue delivery is at-least-once; deduplication must be implemented downstream.
- Do not use D1 for high-volume event storage.

## Architecture target
Browser SDK → Cloudflare Worker ingestion → Cloudflare Queue → processor → ClickHouse.
D1: site/product configuration and metadata.
Durable Objects: realtime fan-out.
R2: approved exports/archive/snapshot storage.
Dashboard/API: authenticated tenant-scoped queries.

## Release rule
Do not install the tracker on a live website or call a deployment production-ready until an end-to-end test confirms event receipt, queue delivery, ClickHouse persistence, deduplication, query visibility, privacy controls and rollback.

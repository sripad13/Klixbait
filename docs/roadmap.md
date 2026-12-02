# Kliqbaits Product & Build Roadmap

## Product goal
Kliqbaits is a privacy-first analytics and attribution platform that explains what visitors do, where they came from, what converts, and which acquisition journeys generate revenue—including discovery through AI platforms.

## Product pillars
1. Reliable, privacy-aware web event collection.
2. Realtime and historical traffic analytics.
3. Pseudonymous visitor and session timelines.
4. Engagement measurement based on visible/active signals, not tab-open duration.
5. Click and scroll heatmaps without capturing page text or form data.
6. Goals, conversions, funnels and revenue attribution.
7. Payment-provider integrations with verified server-side payment events.
8. AI referral and known-crawler analytics, explicitly distinguishing visits from citations.
9. AI visibility monitoring (tracked questions, answer snapshots, brand/competitor mentions and citations) as a later module.
10. Read-only, scoped API/MCP analytics access.

## Navigation proposal
### Analytics
Overview, Realtime, Traffic, Visitors, Journeys, Content, Goals & Funnels, Revenue.
### Growth
AI Traffic, AI Visibility, Questions, Sources, Crawlers, SEO, Search Console, Competitors.
### Profile / Setup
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

### M4 — Goals, funnels & revenue attribution (core differentiator)
- [ ] Event-based goals and conversion definitions.
- [ ] Multi-step funnels and drop-off.
- [ ] Outbound clicks, downloads and ecommerce events.
- [ ] Revenue attribution by source, medium, campaign, landing page, page, visitor and session.
- [ ] Attribution model and lookback-window configuration (first touch, last non-direct touch; document exact rules).
- [ ] Revenue, orders, refunds, cancellations, taxes, discounts and currency stored distinctly.
- [ ] Server-verified payment events are authoritative; browser purchase events are diagnostic signals only.
- [ ] Deduplicate payment webhooks using provider + provider event ID and order/payment ID.
- [ ] Support partial refunds, full refunds, chargebacks and subscription lifecycle events.
- [ ] Preserve original transaction currency and amount; normalize reporting currency using timestamped FX rates and disclose conversion source.
- [ ] Revenue reconciliation view comparing provider totals with attributed analytics totals.

### M5 — Heatmaps
- [ ] Click map capture with normalized coordinates and safe descriptors.
- [ ] Scroll reach and section visibility.
- [ ] Layout/version handling.
- [ ] Device segmentation and exclusions.
- [ ] Heatmap aggregation and privacy-safe rendering.
- [ ] No session replay in the initial product.

### M6 — AI traffic intelligence
- [ ] AI referral source taxonomy.
- [ ] Known crawler classification separate from referral sessions.
- [ ] AI platform landing pages, engagement and conversions.
- [ ] Crawler visits by page and time.
- [ ] Clearly label that crawler visits do not prove AI citations.

### M7 — Integrations & growth intelligence
- [ ] Payment integration framework; implement Stripe first, then Paddle; evaluate Shopify and app-store sources based on customer demand.
- [ ] Verify webhook signatures and enforce timestamp/replay protections.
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

## Revenue attribution data model
### Browser events (non-authoritative)
- checkout_started, checkout_completed_client, purchase_confirmation_viewed and custom funnel events.
- Include site ID, event ID, session ID, optional pseudonymous visitor ID, timestamp, attribution context and a non-sensitive order reference when configured.
- Never collect card data, payment credentials, checkout form values or personal data in event properties.

### Server-side payment events (authoritative)
- Tenant/site ID, provider, provider event ID, provider object/order ID, event type, event timestamp, received timestamp.
- Amount in integer minor units, ISO 4217 currency, tax, shipping, discount and refund amounts as distinct fields where provider supplies them.
- Payment status and subscription lifecycle state.
- Safe join key to the Kliqbaits session/visitor, passed through checkout metadata or a first-party server integration.
- Store provider payload only after strict allowlisting/redaction; do not persist unrestricted webhook bodies.

### Attribution rules
- Resolve payment to the checkout/session association first; otherwise use an explicitly documented fallback attribution rule.
- Keep first-touch and last-non-direct attribution separately; never silently overwrite raw touchpoints.
- Separate gross sales, discounts, refunds, chargebacks, tax and net revenue.
- Do not infer user identity from payment email or billing details.
- Provide deletion and retention controls for join mappings.

## Privacy and security rules
- No fingerprinting.
- Never collect keystrokes, typed text, form values, passwords, payment details or arbitrary page text.
- Mask/exclude sensitive DOM elements from interaction metadata.
- Keep direct identifiers out of default analytics.
- Treat client-provided geo/device metadata as untrusted.
- Cookieless does not automatically exempt a site from consent or legal requirements.
- Use tenant/site-scoped authorization, deletion and retention.
- Verify payment webhook signatures; enforce replay protection and idempotency.
- Queue delivery is at-least-once; deduplication must be implemented downstream.
- Do not use D1 for high-volume event storage.

## Architecture target
Browser SDK → Cloudflare Worker ingestion → Cloudflare Queue → processor → ClickHouse.
Payment provider webhook → dedicated authenticated Worker endpoint → signature verification → idempotent Queue → ClickHouse.
D1: site/product configuration, integration credentials references, goals and metadata.
Durable Objects: realtime fan-out.
R2: approved exports/archive/snapshots; avoid unrestricted raw payment payload storage.
Dashboard/API: authenticated tenant-scoped queries.

## Release rule
Do not install the tracker on a live website or call a deployment production-ready until end-to-end tests confirm event receipt, queue delivery, ClickHouse persistence, deduplication, query visibility, payment webhook verification, refund handling, privacy controls and rollback.

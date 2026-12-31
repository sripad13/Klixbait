# Event schema — planning baseline

The current SDK envelope is an early v1. Expand it through explicit schema versions and migration discipline. Keep browser analytics events separate from authoritative server-side commerce events.

## Common browser envelope
- schema version
- stable event ID generated before retry (or server-side idempotency key)
- site ID
- session ID
- optional configurable pseudonymous visitor ID (omitted in session-only mode)
- event type and event name
- client timestamp and server received timestamp
- page URL/path and bounded page title
- first-touch and current attribution/referrer/campaign context
- validated, bounded custom properties
- source classification only when derived from validated rules; client hints remain untrusted

## Browser event types
- pageview/navigation
- custom/conversion
- checkout_started
- checkout_completed_client (diagnostic only; never authoritative revenue)
- purchase_confirmation_viewed (diagnostic only)
- engagement heartbeat and active-time segments
- click/interaction (safe element metadata only)
- scroll-depth/section visibility
- outbound click and download
- optional ecommerce funnel events

## Authoritative payment event envelope
Payment events must arrive through a dedicated server-to-server integration or authenticated webhook endpoint, never as trusted browser events.

Required normalized fields:
- schema version and internal event ID
- tenant/site ID
- provider name
- provider event ID (unique idempotency key scoped to provider/account)
- provider payment/order/subscription object ID
- normalized event type and payment status
- provider event timestamp and Kliqbaits received timestamp
- amount in integer minor units and ISO 4217 currency
- gross amount, discount, tax, shipping, refund and chargeback amounts as distinct optional values
- safe checkout association key, session ID and optional pseudonymous visitor ID when available
- subscription period/status fields where applicable

Never store card numbers, CVV, bank credentials, payment secrets, billing email/address or unrestricted raw webhook bodies in analytics events. Verify provider signatures, timestamp tolerance and replay protection before enqueueing. Retain a redacted allowlisted payload only when required for debugging and under a short configured retention.

## Commerce lifecycle
Support normalized events for:
- checkout created/started
- payment succeeded/failed
- order completed/cancelled
- refund issued (partial and full)
- chargeback/dispute opened/resolved
- subscription created/renewed/paused/cancelled
- trial started/converted/ended

Do not count a client-side purchase confirmation as a completed payment. Handle out-of-order webhook delivery and provider retries idempotently. Preserve immutable provider event IDs and link refunds to the original payment/order.

## Attribution context
Keep first-touch and last-non-direct touchpoints separately. Capture source, medium, campaign, referrer, landing page and timestamp. Record the configured attribution model and lookback window used in each report. Resolve payments through an explicit checkout/session association first; do not infer identity from payment contact details.

## Privacy constraints
Never capture typed text, input values, password fields, keystrokes, payment form values or raw page text. Apply exclusions and masking. Client-supplied geo/device details are untrusted; enrichment is server-side. Do not use payment personal data to build visitor identity.

## Suspected bots
Each event says what the browser had seen when it was sent (`by`): `input` (a touch, key or pointer, never which), `stay` (looked at for five seconds), `quiet` or `auto` (the browser is run by a program). A later `alive` message clears the events that were sent too early. `events.bot` is empty for people, `quiet` while undecided, then `still`, `auto` or `network <company>`. Every report counts only the first; undecided visits join as soon as someone touches the page or looks at it for five seconds. The network's owner is matched against a list of server companies; only that company's name is stored.

## Returning readers
The browser keeps one date, its last visit, in `localStorage`, and the first event of a visit carries the days since then (`back`, -1 for a first visit). There is no visitor id. Nothing is stored or sent for European time zones, or with Global Privacy Control or Do Not Track on, because storage that isn't strictly needed requires consent there.

## Visitor and session aggregation
Visitor history must be configurable and pseudonymous. Session boundaries, active time, attribution and identity reset must be defined before production. Active time requires visibility/activity signals and idle detection; it is not page-open duration.

## Heatmap payload
Normalized coordinates, viewport/document sizes, scroll offsets, device class, safe element descriptors and page layout/version. No arbitrary DOM text.

## Idempotency and migration
Queue delivery is at-least-once. Deduplicate browser events by stable internal event ID and payment events by provider/account + provider event ID. Model refunds and corrections as new immutable lifecycle events rather than overwriting original payment facts. Schema additions require versioned migrations and replay-safe consumers.

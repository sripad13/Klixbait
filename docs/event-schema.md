# Event schema — planning baseline

The current SDK envelope is an early v1. Before production, expand it to cover the following event categories while retaining versioning and migration discipline.

## Common envelope
- schema version
- event ID generated deterministically or server-side with retry stability
- site ID
- session ID
- configurable pseudonymous visitor ID (omitted in session-only mode)
- event type and event name
- client timestamp and server received timestamp
- page URL/path and bounded page title
- attribution/referrer and campaign data
- validated, bounded custom properties

## Event types
- pageview/navigation
- custom/conversion
- engagement heartbeat and active-time segments
- click/interaction (safe element metadata only)
- scroll-depth/section visibility
- outbound click and download
- optional ecommerce events

## Privacy constraints
Never capture typed text, input values, password fields, keystrokes or raw page text. Apply exclusions and masking. Client-supplied geo/device details are untrusted; enrichment is server-side.

## Visitor and session aggregation
Visitor history must be configurable and pseudonymous. Session boundaries, active time, attribution and identity reset must be defined before production. Active time requires visibility/activity signals and idle detection; it is not page-open duration.

## Heatmap payload
Normalised coordinates, viewport/document sizes, scroll offsets, device class, safe element descriptors and page layout/version. No arbitrary DOM text.

Schema additions require a versioned migration strategy. Queue delivery is at-least-once; deduplication must be implemented downstream.

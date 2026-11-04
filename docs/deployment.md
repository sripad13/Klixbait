# Deployment checklist

## Cloudflare resources
1. Create Queue `klixbait-events`.
2. Configure the queue producer in `apps/ingest/wrangler.jsonc`.
3. Add the queue consumer processor in a later milestone.
4. Set `ALLOWED_ORIGINS` to exact permitted origins (first test: `https://work.falsewinger.com`).
5. Deploy the Worker and verify `/health`.
6. Provision analytical storage before accepting production traffic.

## Local development
```sh
corepack enable
pnpm install
pnpm --filter @klixbait/ingest dev
```

## Secrets
Never put Cloudflare API tokens, privileged credentials or signing secrets in Git. Use Cloudflare secrets/environment variables.

## Current limitations
- This scaffold does not yet create sites, issue site IDs, process queue messages or persist analytics.
- The public endpoint requires an exact origin allowlist.
- The tracker currently captures pageviews and custom events only. Click/scroll heatmap capture is a separate opt-in module to implement after ingestion/storage is ready.
- Do not install on the public test site until Worker, queue consumer, storage and site configuration are deployed and tested end-to-end.

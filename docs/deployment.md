# Deployment

One Worker, `klixbait-ingest`, does everything: collects events (`/v1/collect`), processes the queue, serves the private API (`/api/*`), the dashboard, and the tracker script (`/k.js`). Merging to `main` deploys it to https://kliqbaits.falsewinger.com (the older klixbait-ingest.sripad48.workers.dev address still works); the dashboard and tracker are built by `build:site` during that deploy.

## Before a deploy that adds a migration
Migrations are not run by the deploy. Apply them first:
```sh
npx wrangler d1 migrations apply kliqbaits-events --remote --config apps/ingest/wrangler.jsonc
```

## Dashboard password
Set the Worker secret `DASHBOARD_PASSWORD` (12 characters or more). Until it is set, the API refuses everyone. Changing it signs everyone out. Sign-in allows 5 tries a minute per address.

## Adding a website
Add `"site_id": "https://origin"` to `SITES` in both `wrangler.jsonc` files (production and `previews`), then put this in the site's head:
```html
<script defer src="https://kliqbaits.falsewinger.com/k.js" data-site="site_id"></script>
```
To report one site inside another, give it `{ "origin": "https://…", "part_of": "main_site_id" }` instead. It keeps its own id and tracker line, but has no entry of its own in the dashboard.

On WordPress, install `integrations/wordpress/kliqbaits` as a plugin instead (Plugins, Add New, Upload) and set the site id in Settings, Kliqbaits. It leaves out signed-in editors.

Events are accepted only when the site id and the page's origin match.

## What is stored about visitors
- A random id per browser session. No cookies, no fingerprint.
- Country, device type and browser name. The IP address and full user agent are never stored.
- City and position (rounded to about 11 km) for the live map; the daily job deletes them after 24 hours.
- URLs keep only the path and `utm_*` values.

## Local development
```sh
corepack enable && pnpm install
pnpm --filter @klixbait/ingest dev
pnpm --filter @klixbait/dashboard exec vite --mode sample   # dashboard with invented data
```
## Google search words
Optional secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: an OAuth client for a web application, with the return address `https://kliqbaits.falsewinger.com/api/google/callback` and the Search Console API turned on. Publish the consent screen ("In production"), or Google ends the connection every seven days. The owner then connects from the Search page. The token is stored encrypted with a key made from `DASHBOARD_PASSWORD`, so changing the password means connecting again.

## Alerts on phones
Nothing to set up. The Worker makes its own signing key on first use and keeps it in `settings`; deleting it silences every device. Pushes carry no content.

Never put tokens or secrets in Git.

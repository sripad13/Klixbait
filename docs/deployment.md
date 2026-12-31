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

If addresses can hold names, keys or numbers (an app with accounts), add `data-known` with the words that may be sent, such as `data-known="login calendar team"`. Every other part of an address becomes `*` before it leaves the browser, and those pages send no title.
To report one site inside another, give it `{ "origin": "https://…", "part_of": "main_site_id" }` instead. It keeps its own id and tracker line, but has no entry of its own in the dashboard. A main site may also be `{ "origin": "https://…", "name": "example.com" }`: it is shown as `example.com`, and links between its subdomains count as its own.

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
Optional secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: an OAuth client for a web application, with the return address `https://kliqbaits.falsewinger.com/api/google/callback` and the Search Console API turned on. Publish the consent screen ("In production"), or Google ends the connection every seven days. The owner then connects from the Search page. The token is stored encrypted with a key made from `DASHBOARD_PASSWORD`, so changing the password means connecting again. The History page uses the same client to import past figures: turn on the Google Analytics Data API and the Google Analytics Admin API too, and run `migrations/0007_import.sql` before deploying.

## Accounts
Three people besides the owner can sign up, with one website each (`MAX_USERS` in `apps/ingest/src/accounts.ts`). The owner still signs in with `DASHBOARD_PASSWORD`, from "Owner login" at the foot of the front page, and manages accounts under More, Account.

- **Google:** on when the var `GOOGLE_LOGIN` is `"on"` (off until the move to kliqbaits.com, because Google shows the name of the project the client belongs to). Uses the same OAuth client and return address as the search words.
- **Email:** the browser sends a key stretched from the password, never the password. Addresses are stored as not verified, and there is no reset by email yet. The same address never joins two ways of signing in.
- **Apple:** the button appears once `APPLE_SERVICES_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_KEY` (the .p8 file's text) are set as secrets. This needs a paid Apple Developer membership. Return address: `https://kliqbaits.falsewinger.com/api/apple/callback`.
- `OWNER_EMAIL` (optional secret): signing in with Google or Apple using this verified address opens the owner's dashboard instead of taking a place.

After sign-in the API works with a copy of `SITES` that holds only that account's site, so a report can't be asked for another one. `GUEST_LIMIT` caps what one guest site may send, because the database's daily allowance is shared.

## Alerts on phones
Nothing to set up. The Worker makes its own signing key on first use and keeps it in `settings`; deleting it silences every device. Pushes carry no content.

Never put tokens or secrets in Git.

Database allowance: the free plan stops all queries, counting included, after 5 million rows read or 100,000 written a day. Finished days are therefore summed up once, at night (`daily`, `reading`, `ga_stories`), and reports read those plus today's visits. Measured with D1's local engine: an overview reads about 67,000 rows at 300 views a day, 282,000 at 3,000 and 842,000 at 10,000, however long the site has been counted. A page view writes about 6 rows. `DAILY_READS` in wrangler.jsonc is the budget: past its share the dashboard shows its last copy, so reports can never stop the counting. Set it to 0 after moving to Workers Paid. Run `migrations/0008_summaries.sql` before deploying this version.

Posts: a link made on the Posts page carries `utm_campaign=kb-<six characters>`, which names the post and nothing about the reader. The tracker repeats that tag on game starts and on the reading figures of the first page. Reports read only tagged rows, through two partial indexes.

AI assistants: `/mcp` answers the Model Context Protocol (2026-07-28, and 2025-03-26 to 2025-11-25), read-only. Sign-in is OAuth 2.1 with PKCE under `/oauth/*`: registrations are signed, not stored; the person says yes in the dashboard; keys are stored as digests in `connections` and end when `DASHBOARD_PASSWORD` changes. Assistants get totals only, never single visitors or private rooms, and share the owner's daily read budget. Run `migrations/0009_posts.sql` before deploying this version.

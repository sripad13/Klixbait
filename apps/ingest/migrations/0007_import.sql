-- First-day curves of stories from before Kliqbaits, from Google Analytics. `hours`: a JSON list of views in each of the 24 hours after `start`.
-- Imported daily totals live in `daily` with kind 'ga'; which days they cover is in `settings` under 'history:<site>'.
CREATE TABLE ga_stories (site_id TEXT NOT NULL, path TEXT NOT NULL, origin TEXT NOT NULL, title TEXT, start INTEGER NOT NULL, hours TEXT NOT NULL, PRIMARY KEY (site_id, path)) WITHOUT ROWID;

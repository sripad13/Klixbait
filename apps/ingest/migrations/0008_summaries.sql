-- One row per page and finished day, so reports no longer read every visit again. Path '' holds the day's loading speed over all pages.
CREATE TABLE reading (site_id TEXT NOT NULL, day TEXT NOT NULL, path TEXT NOT NULL, origin TEXT, title TEXT, author TEXT, section TEXT, published TEXT, missing INTEGER NOT NULL, missing_at INTEGER, missing_from TEXT, sessions INTEGER NOT NULL, visits INTEGER NOT NULL, views INTEGER NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, shares INTEGER NOT NULL, players INTEGER NOT NULL, repeaters INTEGER NOT NULL, replays INTEGER NOT NULL, reads INTEGER NOT NULL, scroll INTEGER NOT NULL, most INTEGER NOT NULL, seconds INTEGER NOT NULL, timed INTEGER NOT NULL, lcp INTEGER, rage INTEGER NOT NULL, dead INTEGER NOT NULL, PRIMARY KEY (site_id, day, path)) WITHOUT ROWID;
-- Without this, every look at reading depth goes through all pages of all days.
CREATE INDEX leaves_site_at ON leaves (site_id, at);
-- Our own finished stories join the ones from Google Analytics. `own` 1: counted by Kliqbaits.
ALTER TABLE ga_stories ADD COLUMN own INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ga_stories ADD COLUMN source TEXT;
ALTER TABLE ga_stories ADD COLUMN kind TEXT;
ALTER TABLE ga_stories ADD COLUMN most REAL;
ALTER TABLE ga_stories ADD COLUMN seconds REAL;

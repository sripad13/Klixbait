-- Links made for a post, message or newsletter. Their visits carry utm_campaign=kb-<id>, so no visitor needs an ID.
CREATE TABLE posts (site_id TEXT NOT NULL, id TEXT NOT NULL, page TEXT NOT NULL, place TEXT NOT NULL, note TEXT, created INTEGER NOT NULL, PRIMARY KEY (site_id, id)) WITHOUT ROWID;
-- The post a page view came from; empty for all others.
ALTER TABLE leaves ADD COLUMN campaign TEXT;
CREATE INDEX events_campaign ON events (site_id, campaign, received_at) WHERE campaign IS NOT NULL;
CREATE INDEX leaves_campaign ON leaves (site_id, campaign, at) WHERE campaign IS NOT NULL;
-- AI assistants that may read an account's figures; owner '' is the owner. `digest` belongs to the one-time code until `until`, then to the key it was exchanged for.
CREATE TABLE connections (digest TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, name TEXT NOT NULL, host TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER, until INTEGER, challenge TEXT, back TEXT) WITHOUT ROWID;

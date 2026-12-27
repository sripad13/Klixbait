-- Context derived at ingest. The IP address and full user agent are never stored.
ALTER TABLE events ADD COLUMN source TEXT;       -- NULL: internal navigation or direct
ALTER TABLE events ADD COLUMN source_kind TEXT;  -- ai | search | social | referral | campaign
ALTER TABLE events ADD COLUMN campaign TEXT;
ALTER TABLE events ADD COLUMN device TEXT;       -- desktop | mobile | tablet
ALTER TABLE events ADD COLUMN browser TEXT;
ALTER TABLE events ADD COLUMN country TEXT;      -- ISO 3166-1 alpha-2
-- Only for the realtime map; the daily job clears these four after 24 hours.
ALTER TABLE events ADD COLUMN city TEXT;
ALTER TABLE events ADD COLUMN lat REAL;          -- rounded to 0.1 degree (about 11 km)
ALTER TABLE events ADD COLUMN lng REAL;
ALTER TABLE events ADD COLUMN tz TEXT;

-- Daily totals per site, so a year can be shown without reading a year of events.
-- One 'total' row marks a day as done; the other rows are the day's top names per list.
CREATE TABLE daily (
  site_id TEXT    NOT NULL,
  dim     TEXT    NOT NULL, -- total | page | entry | exit | source | campaign | country | device | browser | event
  day     TEXT    NOT NULL, -- YYYY-MM-DD in the owner's time zone (TIME_OFFSET)
  name    TEXT    NOT NULL,
  kind    TEXT    NOT NULL, -- the kind of source, else ''
  visits  INTEGER NOT NULL,
  views   INTEGER NOT NULL,
  bounces INTEGER NOT NULL, -- these three only on 'total' rows
  seconds INTEGER NOT NULL,
  timed   INTEGER NOT NULL, -- visits that "seconds" adds up
  PRIMARY KEY (site_id, dim, day, name, kind)
) WITHOUT ROWID;

CREATE TABLE notes (
  site_id TEXT NOT NULL, id TEXT NOT NULL,
  day     TEXT NOT NULL, -- YYYY-MM-DD
  text    TEXT NOT NULL,
  PRIMARY KEY (site_id, id)
) WITHOUT ROWID;

-- Positions like "taps": quick repeated taps, and taps on something that looks like a button but did nothing.
ALTER TABLE leaves ADD COLUMN rage TEXT;
ALTER TABLE leaves ADD COLUMN dead TEXT;

-- One row per page view, sent when the reader leaves. No session id: it can't be tied to a visit.
CREATE TABLE leaves (
  site_id TEXT    NOT NULL,
  path    TEXT    NOT NULL,
  view_id TEXT    NOT NULL, -- random, so a later message for the same view replaces the first
  at      INTEGER NOT NULL, -- epoch ms, set by the ingest Worker
  origin  TEXT    NOT NULL,
  device  TEXT    NOT NULL,
  scroll  INTEGER NOT NULL, -- deepest point seen, percent of the page
  seconds INTEGER NOT NULL, -- time the page was visible
  lcp     INTEGER,          -- ms until the largest thing on the page was drawn
  taps    TEXT,             -- JSON [[x, y], ...]: px from the page's centre line, 1/10000 of its height
  next    TEXT,             -- link to another address that ended the view
  PRIMARY KEY (site_id, path, view_id)
) WITHOUT ROWID;

CREATE TABLE goals (
  site_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
  kind    TEXT NOT NULL, -- event | page
  target  TEXT NOT NULL, -- event name, or page; a page may end in * to match everything below it
  PRIMARY KEY (site_id, id)
) WITHOUT ROWID;

CREATE TABLE alerts (
  site_id TEXT NOT NULL, id TEXT NOT NULL, -- the id says what and when, so nothing is reported twice
  at INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
  PRIMARY KEY (site_id, id)
) WITHOUT ROWID;

CREATE TABLE shares (
  digest  TEXT PRIMARY KEY, -- SHA-256 of the link's secret; the secret itself is never stored
  site_id TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL
) WITHOUT ROWID;

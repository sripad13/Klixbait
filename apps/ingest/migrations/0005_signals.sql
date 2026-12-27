-- Why a visit looks automated: 'auto' (the browser says a program drives it), 'network <name>' (comes from a
-- server company and nobody touched the page), 'still' (left within seconds, untouched). 'quiet' is undecided: too new to say.
ALTER TABLE events ADD COLUMN bot TEXT;
-- Days since this browser's last visit, -1 for a first one; on the first event of a visit. The browser keeps only a date, never an id.
ALTER TABLE events ADD COLUMN back INTEGER;

-- Phones and laptops that asked for alerts.
CREATE TABLE push (endpoint TEXT PRIMARY KEY, created INTEGER NOT NULL) WITHOUT ROWID;
-- Keys the Worker makes for itself, and the encrypted Google connection.
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

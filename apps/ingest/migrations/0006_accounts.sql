-- People who sign up. The owner isn't here: that login is the Worker's own password.
-- `subject`: Google's or Apple's id for the person, or the email address for an email login. `secret`: salt.digest, only for email.
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, verified INTEGER NOT NULL, provider TEXT NOT NULL, subject TEXT NOT NULL, secret TEXT, created INTEGER NOT NULL, UNIQUE (provider, subject));
-- One each: user_id is unique. An address belongs to one account only.
CREATE TABLE user_sites (id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, origin TEXT NOT NULL UNIQUE, created INTEGER NOT NULL);
-- Whose alerts a device gets; empty for the owner.
ALTER TABLE push ADD COLUMN owner TEXT NOT NULL DEFAULT '';

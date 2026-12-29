// Accounts for people other than the owner: three at most, one site each.
import { same, sign } from "./auth.ts";
import type { Env, Site } from "./index.ts";
import { originOf, rootOf } from "./index.ts";
import type { Me } from "./types.ts";

export const MAX_USERS = 3;
export type Person = { provider: "google" | "apple" | "email"; subject: string; email: string; verified: boolean };
export type Account = { id: string; email: string; verified: number; provider: string; site: string | null; origin: string | null };
const id = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
export function cleanEmail(v: unknown): string | undefined {
  const e = typeof v === "string" ? v.trim().toLowerCase() : ""; return e.length <= 200 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(e) ? e : undefined;
}
/** The browser sends a key stretched from the password (600,000 rounds), never the password, so a plain digest is enough here. */
const goodKey = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

export async function account(db: D1Database, user: string): Promise<Account | undefined> {
  return (await db.prepare("SELECT u.id, u.email, u.verified, u.provider, s.id AS site, s.origin FROM users u LEFT JOIN user_sites s ON s.user_id = u.id WHERE u.id = ?").bind(user).all<Account>()).results[0];
}
export async function placesLeft(db: D1Database): Promise<number> {
  try { return Math.max(0, MAX_USERS - ((await db.prepare("SELECT count(*) AS n FROM users").all<{ n: number }>()).results[0]?.n ?? 0)); } catch { return 0; }
}
/**
 * Finds the person, or makes an account while there is a place left. Two ways of signing in are never joined because the address matches:
 * an email login isn't verified yet, so whoever typed the address first could otherwise read what its real owner sees.
 */
export async function enter(db: D1Database, p: Person, now: number, secret: string | null = null): Promise<{ user: string } | { error: "other_method" | "full" }> {
  const find = async () => (await db.prepare("SELECT id FROM users WHERE provider = ? AND subject = ?").bind(p.provider, p.subject).all<{ id: string }>()).results[0]?.id;
  const known = await find(); if (known) return { user: known };
  // One statement, so two people can't take the last place together.
  await db.prepare("INSERT OR IGNORE INTO users (id, email, verified, provider, subject, secret, created) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT count(*) FROM users) < ?8").bind(id(12), p.email, p.verified ? 1 : 0, p.provider, p.subject, secret, now, MAX_USERS).run();
  const made = await find(); if (made) return { user: made };
  return { error: (await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(p.email).all()).results.length ? "other_method" : "full" };
}
export async function signUp(db: D1Database, body: unknown, now: number): Promise<{ user: string } | { error: string }> {
  const b = body as { email?: unknown; key?: unknown } | null, email = cleanEmail(b?.email); if (!email) return { error: "bad_email" }; if (!goodKey(b?.key)) return { error: "bad_password" };
  if ((await db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).all()).results.length) return { error: "email_taken" };
  const salt = id(16), secret = `${salt}.${await sign(salt, b.key)}`, made = await enter(db, { provider: "email", subject: email, email, verified: false }, now, secret); if ("error" in made) return made;
  // Someone else may have taken the address between the two steps; only the one whose key was stored gets in.
  return (await signIn(db, body)) ?? { error: "email_taken" };
}
export async function signIn(db: D1Database, body: unknown): Promise<{ user: string } | undefined> {
  const b = body as { email?: unknown; key?: unknown } | null, email = cleanEmail(b?.email); if (!email || !goodKey(b?.key)) return undefined;
  const found = (await db.prepare("SELECT id, secret FROM users WHERE provider = 'email' AND subject = ?").bind(email).all<{ id: string; secret: string }>()).results[0], [salt, digest] = (found?.secret ?? "none.").split(".");
  // The same work for an unknown address, so the answer takes as long.
  const mine = await sign(salt!, b.key); return found && digest && same(mine, digest) ? { user: found.id } : undefined;
}

/** "example.com", "https://www.example.com/page" → the address itself, or undefined if it can't be a public website. */
export function siteOrigin(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 300) return undefined; const text = v.trim();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "https://" + text), h = u.hostname;
    return u.protocol === "https:" && !u.port && !u.username && h.length <= 253 && /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(h) && !/\.(local|localhost|internal|test|example|invalid)$/.test(h) ? u.origin : undefined;
  } catch { return undefined; }
}
export const twin = (origin: string) => origin.startsWith("https://www.") ? "https://" + origin.slice(12) : origin.replace("https://", "https://www.");
export async function addSite(env: Env, user: string, address: unknown, now: number): Promise<{ id: string } | { error: string }> {
  const origin = siteOrigin(address); if (!origin) return { error: "bad_site" }; const host = new URL(origin).hostname.replace(/^www\./, "");
  if (Object.keys(env.SITES).some(k => { const r = rootOf(env.SITES, k); return host === r || host.endsWith("." + r); })) return { error: "site_taken" };
  await env.DB.prepare("INSERT OR IGNORE INTO user_sites (id, user_id, origin, created) SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM user_sites WHERE origin IN (?3, ?5))").bind("u_" + id(8), user, origin, now, twin(origin)).run();
  forget(); const mine = await account(env.DB, user); return mine?.origin === origin ? { id: mine.site! } : { error: mine?.site ? "one_site" : "site_taken" };
}
/** Everything counted for a site goes with it. */
export async function removeSite(db: D1Database, user: string): Promise<void> {
  const site = (await account(db, user))?.site; if (!site) return;
  // The site first: from then on nothing new is taken in for it.
  await db.prepare("DELETE FROM user_sites WHERE user_id = ?").bind(user).run(); forget();
  await db.batch([...["events", "leaves", "daily", "notes", "goals", "alerts", "shares", "ga_stories", "reading", "posts"].map(t => db.prepare(`DELETE FROM ${t} WHERE site_id = ?`).bind(site)), db.prepare("DELETE FROM settings WHERE key IN (?, ?, ?)").bind("google:" + user, "ga:" + user, "history:" + site)]);
}
export async function removeUser(db: D1Database, user: string): Promise<void> {
  await removeSite(db, user); await db.batch([db.prepare("DELETE FROM push WHERE owner = ?").bind(user), db.prepare("DELETE FROM connections WHERE owner = ?").bind(user), db.prepare("DELETE FROM users WHERE id = ?").bind(user)]);
}
export const people = async (db: D1Database) => (await db.prepare("SELECT u.id, u.email, u.verified, u.provider, u.created, s.origin FROM users u LEFT JOIN user_sites s ON s.user_id = u.id ORDER BY u.created").all()).results;
const named = (sites: Record<string, Site>) => Object.entries(sites).filter(([, s]) => typeof s === "string").map(([id, s]) => ({ id, name: new URL(originOf(s)).host }));
export const me = (sites: Record<string, Site>, a?: Account): Me => a ? { owner: false, email: a.email, verified: !!a.verified, provider: a.provider, sites: named(sites) } : { owner: true, sites: named(sites) };

// People's sites, remembered for half a minute so that counting a visit doesn't cost a lookup each time.
type Known = { sites: Record<string, string>; owners: Map<string, string> };
let kept: Known & { at: number; db: D1Database } | undefined;
const forget = () => { kept = undefined; };
export async function userSites(env: Env, now: number): Promise<Known> {
  if (kept && kept.db === env.DB && now - kept.at < 30_000) return kept;
  try {
    const { results } = await env.DB.prepare("SELECT id, user_id, origin FROM user_sites").all<{ id: string; user_id: string; origin: string }>();
    const known: Known = { sites: Object.fromEntries(results.map(r => [r.id, r.origin])), owners: new Map(results.map(r => [r.id, r.user_id])) };
    kept = { at: now, db: env.DB, ...known }; return known;
  } catch { console.error("kliqbaits: accounts not readable"); return { sites: {}, owners: new Map() }; }
}
export const withPeople = async (env: Env, now: number): Promise<Env> => ({ ...env, SITES: { ...(await userSites(env, now)).sites, ...env.SITES } });

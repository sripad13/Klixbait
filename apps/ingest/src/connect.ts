// Lets an AI assistant (Claude, ChatGPT and others) sign in to read someone's figures: OAuth 2.1 with PKCE, for public clients that register themselves.
import { same, sign } from "./auth.ts";
import type { Connection } from "./types.ts";
const MINUTES = 5, MOST = 20, enc = new TextEncoder();
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)));
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const no = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);
const digest = (secret: string, key: string) => sign(secret, "connection:" + key);
const local = (u: URL) => u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
/** A website over https, or a program on the person's own computer. */
function goodReturn(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 500) return false;
  try { const u = new URL(v); return !u.hash && !u.username && !u.password && (u.protocol === "https:" || local(u)); } catch { return false; }
}
/** Programs on a computer listen on whichever port is free, so the port may differ. */
function listed(back: string, list: string[]): boolean {
  if (list.includes(back)) return true; const u = new URL(back); if (!local(u)) return false; u.port = "";
  return list.some(l => { const x = new URL(l); x.port = ""; return local(x) && x.href === u.href; });
}

type Client = { n: string; r: string[] };
/** Nothing is stored for a registration: the client's id carries it, signed. */
async function client(secret: string, id: string | null): Promise<Client | undefined> {
  const [body, mac] = (id ?? "").split("."); if (!body || !mac || !same(mac, await sign(secret, "client:" + body))) return undefined;
  try { return JSON.parse(unb64(body)) as Client; } catch { return undefined; }
}
const METADATA = (origin: string) => ({ issuer: origin, authorization_endpoint: origin + "/oauth/authorize", token_endpoint: origin + "/oauth/token", registration_endpoint: origin + "/oauth/register", response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code"], token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"], scopes_supported: ["read"], authorization_response_iss_parameter_supported: true });
export const askToSignIn = (origin: string) => json({ error: "invalid_token" }, 401, { "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="read"` });

export async function oauth(request: Request, db: D1Database, secret: string, url: URL, now: number): Promise<Response | undefined> {
  const { origin, pathname: path } = url, GET = request.method === "GET", POST = request.method === "POST";
  if (GET && (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp")) return json({ resource: origin + "/mcp", authorization_servers: [origin], scopes_supported: ["read"], bearer_methods_supported: ["header"], resource_name: "Kliqbaits" });
  if (GET && (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/oauth-authorization-server/mcp")) return json(METADATA(origin));
  if (POST && path === "/oauth/register") {
    let b: { redirect_uris?: unknown; client_name?: unknown }; try { const raw = await request.text(); if (raw.length > 8000) throw 0; b = JSON.parse(raw); } catch { return no("invalid_client_metadata", "Expected JSON"); }
    const back = b?.redirect_uris; if (!Array.isArray(back) || !back.length || back.length > 5 || !back.every(goodReturn)) return no("invalid_redirect_uri", "One to five https or loopback addresses are needed");
    const name = typeof b.client_name === "string" ? b.client_name.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 40) : "", body = b64(enc.encode(JSON.stringify({ n: name, r: back } satisfies Client)));
    return json({ client_id: `${body}.${await sign(secret, "client:" + body)}`, client_id_issued_at: Math.floor(now / 1000), client_name: name || undefined, redirect_uris: back, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "read" }, 201);
  }
  // Only the dashboard can see who is signed in (its cookie is SameSite=Strict), so it asks the person there.
  if (GET && path === "/oauth/authorize") return new Response(null, { status: 302, headers: { location: `${origin}/#allow=${encodeURIComponent(url.searchParams.toString())}`, "cache-control": "no-store" } });
  if (POST && path === "/oauth/token") {
    const raw = await request.text(), f = new URLSearchParams(raw.slice(0, 8000)); if (f.get("grant_type") !== "authorization_code") return no("unsupported_grant_type", "Only authorization_code");
    const code = f.get("code") ?? "", proof = f.get("code_verifier") ?? "", who = await client(secret, f.get("client_id")); if (!who) return no("invalid_client", "Unknown client", 401);
    if (!/^[0-9a-f]{64}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(proof)) return no("invalid_grant", "Bad code or verifier");
    const at = await digest(secret, "code:" + code), found = (await db.prepare("DELETE FROM connections WHERE digest = ? AND until IS NOT NULL RETURNING id, owner, name, host, created, until, challenge, back").bind(at).all<Connection & { owner: string; until: number; challenge: string; back: string }>()).results[0];
    const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(proof))));
    if (!found || found.until < now || !same(found.challenge, challenge) || found.back !== `${f.get("client_id")} ${f.get("redirect_uri")}` || !fitsResource(f.get("resource"), origin)) return no("invalid_grant", "This code can't be used. Connect again");
    const key = "kb_" + hex(32); await db.prepare("INSERT INTO connections (digest, id, owner, name, host, created) VALUES (?, ?, ?, ?, ?, ?)").bind(await digest(secret, key), found.id, found.owner, found.name, found.host, now).run();
    return json({ access_token: key, token_type: "Bearer", scope: "read" });
  }
  return undefined;
}
const fitsResource = (r: string | null, origin: string) => !r || r.replace(/\/$/, "") === origin + "/mcp" || r.replace(/\/$/, "") === origin;

export type Wish = { name: string; host: string; local: boolean; /** an app whose own address the answer goes to */ known: boolean };
type Asked = { error: string } | { wish: Wish; back: string; id: string; state: string | null; challenge: string };
async function read(secret: string, text: unknown, origin: string): Promise<Asked> {
  if (typeof text !== "string" || text.length > 6000) return { error: "bad_wish" };
  const q = new URLSearchParams(text), id = q.get("client_id"), who = await client(secret, id), back = q.get("redirect_uri"), challenge = q.get("code_challenge") ?? "";
  if (!who || !goodReturn(back) || !listed(back, who.r) || q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !fitsResource(q.get("resource"), origin)) return { error: "bad_wish" };
  const u = new URL(back), known = /^(claude\.ai|claude\.com|chatgpt\.com)$/.exec(u.hostname);
  // A name is only believed when the answer goes to that app's own address.
  return { wish: { name: known ? known[1] === "chatgpt.com" ? "ChatGPT" : "Claude" : who.n || "An app", host: u.host, local: local(u), known: !!known }, back, id: id!, state: q.get("state"), challenge };
}
export async function wish(secret: string, text: unknown, origin: string): Promise<Wish | { error: string }> { const a = await read(secret, text, origin); return "error" in a ? a : a.wish; }
/** The person's answer. `to` is where the browser goes next. */
export async function answer(db: D1Database, secret: string, owner: string, body: unknown, origin: string, now: number): Promise<{ to: string } | { error: string }> {
  const b = body as { ask?: unknown; yes?: unknown } | null, a = await read(secret, b?.ask, origin); if ("error" in a) return a;
  const to = new URL(a.back), done = (k: string, v: string) => { to.searchParams.set(k, v); if (a.state !== null) to.searchParams.set("state", a.state); to.searchParams.set("iss", origin); return { to: to.href }; };
  if (b?.yes !== true) return done("error", "access_denied");
  const code = hex(32); await db.prepare("DELETE FROM connections WHERE until < ?").bind(now).run();
  const made = await db.prepare(`INSERT INTO connections (digest, id, owner, name, host, created, until, challenge, back) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT count(*) FROM connections WHERE owner = ?3) < ${MOST}`).bind(await digest(secret, "code:" + code), hex(8), owner, a.wish.name, a.wish.host, now, now + MINUTES * 60_000, a.challenge, `${a.id} ${a.back}`).run();
  return made.meta.changes ? done("code", code) : { error: "too_many_connections" };
}
/** Whose figures a key opens: "" for the owner, an account's id, or undefined. Changing the owner's password ends every connection. */
export async function holder(db: D1Database, secret: string, header: string | null, now: number): Promise<string | undefined> {
  const key = /^Bearer (kb_[0-9a-f]{64})$/i.exec(header ?? "")?.[1]; if (!key) return undefined;
  const at = await digest(secret, key), found = (await db.prepare("SELECT owner, used FROM connections WHERE digest = ? AND until IS NULL").bind(at).all<{ owner: string; used: number | null }>()).results[0]; if (!found) return undefined;
  if ((found.used ?? 0) < now - 3_600_000) await db.prepare("UPDATE connections SET used = ? WHERE digest = ?").bind(now, at).run();
  return found.owner;
}
export const connections = async (db: D1Database, owner: string) => (await db.prepare("SELECT id, name, host, created, used FROM connections WHERE owner = ? AND until IS NULL ORDER BY created DESC").bind(owner).all<Connection>()).results;
export const disconnect = (db: D1Database, owner: string, id: string) => db.prepare("DELETE FROM connections WHERE owner = ? AND id = ?").bind(owner, id).run();

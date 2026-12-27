// Web Push without a message inside: it only wakes the dashboard's service worker, which then fetches the alerts with the owner's own sign-in.
const enc = new TextEncoder(), url64 = (b: ArrayBuffer | Uint8Array | string) => btoa(String.fromCharCode(...(typeof b === "string" ? enc.encode(b) : new Uint8Array(b)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const SIGN = { name: "ECDSA", namedCurve: "P-256" } as const;
type Keys = { private: JsonWebKey; public: string };

export async function setting(db: D1Database, key: string): Promise<string | undefined> { return (await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).all<{ value: string }>()).results[0]?.value; }
/** Made once and kept: a new pair would silence every phone that signed up with the old one. */
export async function pushKeys(db: D1Database): Promise<Keys> {
  const saved = await setting(db, "push"); if (saved) return JSON.parse(saved) as Keys;
  const pair = await crypto.subtle.generateKey(SIGN, true, ["sign", "verify"]) as CryptoKeyPair;
  const keys: Keys = { private: await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey, public: url64(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer) };
  await db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('push', ?)").bind(JSON.stringify(keys)).run();
  return JSON.parse((await setting(db, "push"))!) as Keys;
}
/** Only the browsers' own push services, so a subscription can't point the Worker at anything else. */
const HOSTS = /^(fcm\.googleapis\.com|jmt17\.google\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com)$/;
export function goodEndpoint(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 1000) return false;
  try { const u = new URL(v); return u.protocol === "https:" && !u.port && HOSTS.test(u.hostname); } catch { return false; }
}
const MAX_DEVICES = 20;
export async function addDevice(db: D1Database, endpoint: unknown, now: number, owner = ""): Promise<{ ok: true } | { error: string }> {
  if (!goodEndpoint(endpoint)) return { error: "bad_device" };
  await db.prepare("INSERT INTO push (endpoint, created, owner) SELECT ?1, ?2, ?4 WHERE (SELECT count(*) FROM push WHERE owner = ?4) < ?3 ON CONFLICT (endpoint) DO UPDATE SET owner = ?4").bind(endpoint, now, MAX_DEVICES, owner).run();
  return (await db.prepare("SELECT 1 FROM push WHERE endpoint = ? AND owner = ?").bind(endpoint, owner).all()).results.length ? { ok: true } : { error: "too_many_devices" };
}
export async function removeDevice(db: D1Database, endpoint: string, owner?: string): Promise<void> { await db.prepare("DELETE FROM push WHERE endpoint = ?1 AND (?2 IS NULL OR owner = ?2)").bind(endpoint, owner ?? null).run(); }

export async function token(keys: Keys, audience: string, now: number): Promise<string> {
  return es256(await crypto.subtle.importKey("jwk", keys.private, SIGN, false, ["sign"]), { aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://kliqbaits.falsewinger.com" });
}
export async function es256(key: CryptoKey, claims: object, head: object = {}): Promise<string> {
  const text = url64(JSON.stringify({ typ: "JWT", alg: "ES256", ...head })) + "." + url64(JSON.stringify(claims));
  return text + "." + url64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(text)));
}
/** Wakes one device, or all of an account. A device that unsubscribed is forgotten. */
export async function wake(db: D1Database, now: number, only?: string, owner = ""): Promise<number> {
  const devices = only ? [only] : (await db.prepare("SELECT endpoint FROM push WHERE owner = ?").bind(owner).all<{ endpoint: string }>()).results.map(d => d.endpoint); if (!devices.length) return 0;
  const keys = await pushKeys(db);
  const sent = await Promise.all(devices.map(async endpoint => {
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { ttl: "43200", urgency: "high", authorization: `vapid t=${await token(keys, new URL(endpoint).origin, now)}, k=${keys.public}` } });
      if (res.status === 404 || res.status === 410) await removeDevice(db, endpoint); else if (!res.ok) console.error("kliqbaits: push not accepted", res.status);
      return res.ok;
    } catch { console.error("kliqbaits: push not sent"); return false; }
  }));
  return sent.filter(Boolean).length;
}

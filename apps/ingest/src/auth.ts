// One shared password, kept as the Worker secret DASHBOARD_PASSWORD. With no secret set, nobody gets in.
const COOKIE = "__Host-kliqbaits", DAYS = 30, enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export async function sign(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
/** Compares fixed-length digests without stopping at the first difference. */
export function same(a: string, b: string): boolean { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
export const ready = (secret?: string): secret is string => !!secret && secret.length >= 12;
export async function checkPassword(secret: string, given: unknown): Promise<boolean> {
  return typeof given === "string" && given.length <= 200 && same(await sign("login", given), await sign("login", secret));
}
/** `user` is empty for the owner. */
export async function sessionCookie(secret: string, now: number, user = ""): Promise<string> {
  const until = String(now + DAYS * 86_400_000) + (user && "." + user);
  return `${COOKIE}=${until}.${await sign(secret, "session:" + until)}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
export const cookie = (header: string | null, name: string) => header?.split(/;\s*/).find(c => c.startsWith(name + "="))?.slice(name.length + 1);
/** Who is signed in: "" for the owner, an account's id, or undefined. The password signs the cookie, so changing it signs everyone out. */
export async function signedIn(secret: string, header: string | null, now: number): Promise<string | undefined> {
  const m = /^(\d+)(?:\.([0-9a-f]+))?\.([0-9a-f]{64})$/.exec(cookie(header, COOKIE) ?? ""); if (!m || Number(m[1]) <= now) return undefined;
  return same(m[3]!, await sign(secret, "session:" + m[1] + (m[2] ? "." + m[2] : ""))) ? m[2] ?? "" : undefined;
}

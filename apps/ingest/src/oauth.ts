// Signing in with Google or Apple. Both send the person back with a code, which only this Worker can turn into who they are.
import { cookie, same, sign } from "./auth.ts";
import { cleanEmail, type Person } from "./accounts.ts";
import { es256 } from "./push.ts";
export type AppleEnv = { APPLE_SERVICES_ID?: string; APPLE_TEAM_ID?: string; APPLE_KEY_ID?: string; APPLE_KEY?: string };
export const appleReady = (e: AppleEnv) => !!(e.APPLE_SERVICES_ID && e.APPLE_TEAM_ID && e.APPLE_KEY_ID && e.APPLE_KEY);

/**
 * A signed ticket that goes out with the person and must come back in the same browser: the address carries it, a cookie carries its secret half.
 * Without the cookie, a stranger could send someone a link that signs them in to the stranger's account. SameSite=None, because Apple comes back with a POST.
 */
const FLOW = "__Host-kliqbaits-flow", MINUTES = 10;
export async function ticket(secret: string, purpose: string, now: number): Promise<{ state: string; cookie: string }> {
  const nonce = crypto.randomUUID(), until = String(now + MINUTES * 60_000);
  return { state: `${until}.${purpose}.${await sign(secret, `flow:${until}:${purpose}:${nonce}`)}`, cookie: `${FLOW}=${nonce}; Path=/; Max-Age=${MINUTES * 60}; HttpOnly; Secure; SameSite=None` };
}
/** What the ticket was for, or undefined if it isn't ours, isn't this browser's or is too old. */
export async function redeem(secret: string, state: string | null, header: string | null, now: number): Promise<string | undefined> {
  const [until, purpose, mac] = (state ?? "").split("."), nonce = cookie(header, FLOW);
  return until && purpose && mac && nonce && /^\d+$/.test(until) && Number(until) > now && same(mac, await sign(secret, `flow:${until}:${purpose}:${nonce}`)) ? purpose : undefined;
}
export const usedTicket = `${FLOW}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None`;
export const go = (to: string, ...cookies: string[]) => { const h = new Headers({ location: to, "cache-control": "no-store" }); for (const c of cookies) h.append("set-cookie", c); return new Response(null, { status: 302, headers: h }); };

/** The token comes straight from the provider over TLS, in answer to our own secret, so its signature adds nothing; who it is for does. */
export function person(provider: "google" | "apple", token: unknown, audience: string, now: number): Person | undefined {
  try {
    const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob((token as string).split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")), x => x.charCodeAt(0)))) as { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean | string };
    const from = provider === "google" ? c.iss === "https://accounts.google.com" || c.iss === "accounts.google.com" : c.iss === "https://appleid.apple.com", email = cleanEmail(c.email);
    return from && c.aud === audience && Number(c.exp) * 1000 > now && c.sub && email ? { provider, subject: c.sub, email, verified: String(c.email_verified) === "true" } : undefined;
  } catch { return undefined; }
}

export function appleAddress(env: AppleEnv, home: string, state: string): string {
  const to = new URL("https://appleid.apple.com/auth/authorize");
  for (const [k, v] of Object.entries({ client_id: env.APPLE_SERVICES_ID!, redirect_uri: home + "/api/apple/callback", response_type: "code", response_mode: "form_post", scope: "email", state })) to.searchParams.set(k, v);
  return to.href;
}
export async function applePerson(env: AppleEnv, home: string, code: string, now: number): Promise<Person | undefined> {
  const raw = Uint8Array.from(atob(env.APPLE_KEY!.replace(/-----[^-]+-----|\\n|\s/g, "")), c => c.charCodeAt(0)), at = Math.floor(now / 1000);
  const key = await crypto.subtle.importKey("pkcs8", raw, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const secret = await es256(key, { iss: env.APPLE_TEAM_ID, iat: at, exp: at + 300, aud: "https://appleid.apple.com", sub: env.APPLE_SERVICES_ID }, { kid: env.APPLE_KEY_ID });
  const res = await fetch("https://appleid.apple.com/auth/token", { method: "POST", body: new URLSearchParams({ client_id: env.APPLE_SERVICES_ID!, client_secret: secret, code, grant_type: "authorization_code", redirect_uri: home + "/api/apple/callback" }) });
  if (!res.ok) { console.error("kliqbaits: Apple sign-in refused", res.status); return undefined; }
  return person("apple", (await res.json() as { id_token?: string }).id_token, env.APPLE_SERVICES_ID!, now);
}

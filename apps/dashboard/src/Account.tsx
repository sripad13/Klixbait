import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { api, SAMPLE, useApi, type ApiError, type Me, type Member } from "./data";
import { ago, Empty, problem, Section, Waiting } from "./ui";
import { Remove } from "./views";
import logo from "/icon.svg";

export type Options = { google: boolean; apple: boolean; left: number };
export const signInOptions = (): Promise<Options> => SAMPLE ? Promise.resolve({ google: true, apple: true, left: 2 }) : api("start");
export const MIN_PASSWORD = 10;
/** The password never leaves the browser: what is sent is a key that takes 600,000 rounds to make, so guessing stays slow even for someone who copies the database. */
async function stretch(email: string, password: string): Promise<string> {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt: enc.encode("kliqbaits:" + email.trim().toLowerCase()) }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const Mark = () => <a className="brand" href="#"><img src={logo} alt="" width="46" height="46" /><span>Kliqbaits</span></a>;

/** `first`: why an earlier try came back, from the address. */
export function SignIn({ up, first, onDone, note }: { up: boolean; first?: string; onDone(): void; note?: ReactNode }) {
  const [options, setOptions] = useState<Options>(), [error, setError] = useState(first), [busy, setBusy] = useState(false), full = up && options?.left === 0;
  useEffect(() => { signInOptions().then(setOptions, (e: ApiError) => setError(e.code)); }, []); useEffect(() => setError(first), [up, first]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), email = String(f.get("email")), password = String(f.get("password")); setError(undefined); if (SAMPLE) return onDone();
    if (up && password.length < MIN_PASSWORD) return setError("short_password");
    setBusy(true); try { await api(up ? "signup" : "signin", { method: "POST", body: JSON.stringify({ email, key: await stretch(email, password) }) }); onDone(); } catch (x) { setError((x as ApiError).code ?? "server"); setBusy(false); }
  };
  const other = (name: string, path: string) => SAMPLE ? <button type="button" className="with" onClick={onDone}>Continue with {name}</button> : <a className="with" href={path}>Continue with {name}</a>;
  return <main className="login night"><form onSubmit={e => void submit(e)}><Mark /><h1>{up ? "Add your site" : "Sign in"}</h1>{note && <p className="login-note first">{note}</p>}
    {full ? <><p className="login-note">All three places are taken for now. If you already have an account, sign in.</p><a className="primary" href="#login">Sign in</a></> : <>
      {(options?.google || options?.apple) && <><div className="withs">{options.google && other("Google", "/api/google/login")}{options.apple && other("Apple", "/api/apple/login")}</div><p className="or"><span>or with email</span></p></>}
      <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={200} aria-describedby="problem" />
      <label htmlFor="new">Password</label><input id="new" name="password" type="password" autoComplete={up ? "new-password" : "current-password"} required aria-describedby={up ? "rule problem" : "problem"} />{up && <small id="rule">At least {MIN_PASSWORD} characters</small>}
      <p id="problem" role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>{busy ? (up ? "Making your account" : "Signing in") : up ? "Create account" : "Sign in"}</button>
      <p className="login-note">{up ? <>Already have an account? <a href="#login">Sign in</a></> : options?.left ? <>New here? <a href="#signup">Add your site</a></> : null}</p></>}
  </form></main>;
}

export function AddSite({ me, onDone, onSignOut }: { me: Me; onDone(): void; onSignOut(): void }) {
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); setError(undefined); api("site", { method: "POST", body: JSON.stringify({ address: new FormData(e.currentTarget).get("address") }) }).then(onDone, (x: ApiError) => { setError(x.code); setBusy(false); }); };
  return <main className="login night"><form onSubmit={submit}><Mark /><h1>Which site is yours?</h1><p className="login-note">Your account holds one website. You get a line of code for it next.</p><label htmlFor="address">Address</label><input id="address" name="address" inputMode="url" autoCapitalize="none" autoComplete="url" placeholder="example.com" required autoFocus aria-describedby="problem" /><p id="problem" role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>{busy ? "Adding" : "Add site"}</button><p className="login-note">Signed in as {me.email}. <button type="button" onClick={onSignOut}>Sign out</button></p></form></main>;
}

const WAY: Record<string, string> = { google: "Google", apple: "Apple", email: "email and password" };
export function AccountView({ me, onError, onChange, onSignOut }: { me: Me; onError(code: string): void; onChange(): void; onSignOut(): void }) { return me.owner ? <People onError={onError} /> : <Mine me={me} onError={onError} onChange={onChange} onSignOut={onSignOut} />; }
function Mine({ me, onError, onChange, onSignOut }: { me: Me; onError(code: string): void; onChange(): void; onSignOut(): void }) {
  const site = me.sites[0], gone = (path: string, then: () => void) => void api(path, { method: "DELETE" }).then(then, (e: ApiError) => onError(e.code));
  return <><ul className="links"><li><div><strong>{me.email}</strong><small>You sign in with {WAY[me.provider!]}.{!me.verified && " This address isn't verified yet. Kliqbaits will ask you to confirm it once it can send email."}</small></div><button className="plain" onClick={onSignOut}>Sign out</button></li>
    {site && <li><div><strong>{site.name}</strong><small>Removing it also deletes everything counted for it. You can add another site after that.</small></div><Remove what="site" onRemove={() => gone("site", onChange)} /></li>}
    <li><div><strong>Close this account</strong><small>Deletes the account, its site and all its figures.</small></div><Remove what="account" onRemove={() => gone("account", onSignOut)} /></li></ul></>;
}
function People({ onError }: { onError(code: string): void }) {
  const { data, error, reload } = useApi<Member[]>("people", onError);
  return <Section title="People with an account" note="Up to three, with one website each. They can't see your sites, and you can't see their figures.">{!data ? <Waiting error={error} retry={reload} what="accounts" /> : !data.length ? <Empty>Nobody has signed up yet.</Empty> : <ul className="links">{data.map(p => <li key={p.id}><div><strong>{p.email}</strong><small>{p.origin ? new URL(p.origin).host : "No site yet"}. Joined {ago(Date.now() - p.created).toLowerCase()} with {WAY[p.provider]}{p.verified ? "" : ", address not verified"}.</small></div><Remove what="account" onRemove={() => { if (!SAMPLE) void api("people?id=" + p.id, { method: "DELETE" }).then(reload, (e: ApiError) => onError(e.code)); }} /></li>)}</ul>}
    <p className="foot">Removing someone deletes their account, their site and everything counted for it.</p></Section>;
}

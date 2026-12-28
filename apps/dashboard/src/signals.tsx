import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Bell, BellOff } from "lucide-react";
import { api, ApiError, query, SAMPLE, useApi, type Bots, type Report, type SearchWords, type Story, type Word } from "./data";
import { pageLabel } from "./pages";
import { PageName } from "./PageName";
import { Change, Choice, Empty, Figures, length, linked, num, pageLink, places, plain, problem, Ranked, Section, share, sourceLabel, Table, Waiting, type Item } from "./ui";
import { Meter, type ViewProps } from "./views";
import { within } from "./Period";

// New and returning
const READERS: [string, string][] = [["new", "First visit"], ["same", "Here earlier the same day"], ["next", "Here the day before"], ["week", "Here 2 to 7 days before"], ["month", "Here 8 to 30 days before"], ["longer", "Here over a month before"]];
export function readers(r: Report): { all: number; back: number; items: Item[] } {
  const n = new Map(r.readers.map(x => [x.name, x.n])), all = r.readers.reduce((a, x) => a + x.n, 0);
  return { all, back: all - (n.get("new") ?? 0), items: READERS.filter(([k]) => n.has(k)).map(([k, label]) => ({ key: k, label: <span>{label}</span>, n: n.get(k)! })) };
}
export function Readers({ r }: { r: Report }) {
  const { all, back, items } = readers(r);
  return <><Ranked title={all ? `${share(back, all)} of visits are from returning readers` : "New and returning readers"} unit="Visits" items={items} total={all} empty="Counting starts with the next visits." />
    <p className="foot">The browser keeps the date of its last visit and nothing else, so nobody gets an ID. Readers in Europe, and anyone who asks not to be tracked, aren't counted here: storing even a date needs their consent. Safari forgets the date after a week away, so the real share is somewhat higher.</p></>;
}

// Suspected bots
const KIND: Record<string, string> = { still: "Left within seconds, untouched", network: "Came from a server company", auto: "Browser run by a program" };
export function SuspectedBots({ site, period, onError }: Pick<ViewProps, "site" | "period" | "onError">) {
  const { data, error, reload } = useApi<Bots>("bots?" + query(site, within(period)), onError);
  return <div id="bots"><Section title="Suspected bots" note="Visits that look automated. They are left out of every other number in Kliqbaits.">
    {!data ? <Waiting error={error} retry={reload} what="suspected bots" /> : !data.visits ? <Empty>None in this period. A visit is judged about half an hour after it starts.</Empty> : <>
      <Figures items={[["Suspected bots", num.format(data.visits)], ["Share of all visits", share(data.visits, data.visits + data.people)], ["People", num.format(data.people)]]} />
      <div className="cols two"><Ranked title="Why they stand out" unit="Visits" items={data.kinds.map(k => ({ key: k.name, label: <span>{KIND[k.name] ?? k.name}</span>, n: k.n }))} total={data.visits} empty="" /><Ranked title="Server companies" unit="Visits" items={plain(data.networks)} limit={6} empty="None from a known server company." /></div>
      <div className="cols two"><Ranked title="Pages they opened" unit="Visits" items={linked(data.pages)} limit={6} empty="No pages." /><Ranked title="Where they came from" unit="Visits" items={places({ countries: data.countries })} limit={6} empty="No locations." /></div></>}
    <p className="foot">Some are people: someone who closes a page at once without touching it looks the same. Crawlers that say who they are, such as Googlebot, are never counted at all.</p></Section></div>;
}

// Stories
export const times = (s: { views: number; usual: number | null }) => s.usual === null ? null : s.usual ? s.views / s.usual : null;
export const Against = ({ v }: { v: number | null }) => v === null ? <>–</> : <b className={v >= 1.15 ? "good" : v < 0.85 ? "bad" : undefined}>{v >= 10 ? Math.round(v) : v.toFixed(1)}×</b>;
const hours = (h: number) => h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.floor(h)} h`;
/** Views so far as a line, the usual story as a dashed one. */
export function Curve({ s }: { s: Story }) {
  const W = 480, H = 150, top = Math.max(4, s.views, ...(s.usualCurve ?? [])), pt = (h: number, v: number) => `${(h / 24 * W).toFixed(1)} ${(H - 4 - v / top * (H - 14)).toFixed(1)}`, now = s.age < 24 ? [...s.curve.map((v, h) => pt(h, v)), pt(s.age, s.views)] : s.curve.map((v, h) => pt(h, v)), [x, y] = now[now.length - 1]!.split(" ");
  return <figure className="curve"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${num.format(s.views)} views after ${hours(s.age)}${s.usual === null ? "" : `, usually ${num.format(Math.round(s.usual))}`}`}><line x1="0" x2={W} y1={H - 4} y2={H - 4} className="grid" />{s.usualCurve && <path className="usual" d={"M" + s.usualCurve.map((v, h) => pt(h, v)).join("L")} />}<path className="line" d={"M" + now.join("L")} /><circle cx={x} cy={y} r="4.5" /></svg><figcaption><span>First reader</span>{s.usualCurve && <span className="key">Usual story</span>}<span>24 h</span></figcaption></figure>;
}
export const storyLabel = (s: Story) => pageLabel(s.name, s.title);
export function StoriesView({ site, period, onError }: ViewProps) {
  const { data, error, reload } = useApi<Story[]>("stories?" + query(site, period), onError); if (!data) return <Waiting error={error} retry={reload} what="your stories" />;
  if (!data.length) return <Empty>No new stories in this period. A story shows up with its first reader, if the page gives search engines a publish date.</Empty>;
  const running = data.filter(s => s.age < 24), done = data.filter(s => s.age >= 24), few = data.every(s => s.usual === null);
  return <>{few && <p className="lede">Comparisons start once five other stories have finished their first 24 hours.</p>}
    {running.length > 0 && <Section title="In their first 24 hours"><div className="stories">{running.map(s => { const v = times(s); return <article key={s.name} className="panel"><h3><a href={pageLink(s.name)}>{storyLabel(s)}</a></h3><p className="stat"><strong>{num.format(s.views)}</strong>{s.views === 1 ? "view" : "views"} in {hours(s.age)}{v !== null && <>, <Against v={v} /> the usual</>}</p><Curve s={s} /><ul>{s.source && <li><span>Most readers from</span><span className="value from">{sourceLabel(s.source, s.kind)}</span></li>}<li><span>Read most of it</span><span className="value"><Meter v={s.most} /></span></li></ul></article>; })}</div></Section>}
    {done.length > 0 && <Section title="Finished their first 24 hours"><Table first="Story" rows={done} limit={20} label={s => <a href={pageLink(s.name)}><span className="page-label"><span>{storyLabel(s)}</span><small>{new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(s.start)}</small></span></a>} file="kliqbaits-stories" columns={[{ head: "Views", cell: s => <b>{num.format(s.views)}</b>, by: s => s.views }, { head: "Against usual", cell: s => <Against v={times(s)} />, by: times }, { head: "Time", cell: s => length(s.seconds), wide: true, by: s => s.seconds }, { head: "Read most", cell: s => <Meter v={s.most} />, wide: true, by: s => s.most }, { head: "Most from", cell: s => s.source ?? "–", wide: true }]} /></Section>}
    <p className="foot">"Usual" is the middle story of the last 90 days at the same age: half did better, half did worse. A story's clock starts with its first reader.</p></>;
}

// Google search words
const place = (p: number | null) => p === null ? "–" : p.toFixed(1), day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(Date.parse(d));
export const Setup = ({ children, title, action }: { title: string; children: ReactNode; action?: ReactNode }) => <div className="notice"><h2>{title}</h2>{children}{action}</div>;
export const Connect = ({ text, history }: { text: string; history?: boolean }) => <a className="primary" href={"/api/google/start" + (history ? "?for=history" : "")}>{text}</a>;
export function SearchView({ site, period, onError }: ViewProps) {
  const { data, error, reload } = useApi<SearchWords>("search?" + query(site, period), onError), [by, setBy] = useState<"words" | "near" | "pages">("words");
  const near = useMemo(() => data?.state === "ready" ? data.words.filter(w => w.position !== null && w.position > 3.5 && w.position <= 15).sort((a, b) => b.shown - a.shown) : [], [data]);
  if (!data) return <Waiting error={error} retry={reload} what="Google's figures" />;
  if (data.state === "setup") return <Setup title="Google isn't set up yet"><p>Google asks every app that reads Search Console to have its own client ID. Once Kliqbaits has one, a Connect button appears here.</p><p>In Google Cloud, make an OAuth client for a web application with this return address, then add its ID and secret to Cloudflare as GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.</p><code className="link">{location.origin}/api/google/callback</code></Setup>;
  if (data.state === "connect") return <Setup title="See which searches bring people" action={<Connect text="Connect Google" />}><p>Sign in with the Google account that has your site in Search Console. Kliqbaits can only read the figures, never change anything.</p></Setup>;
  if (data.state === "reconnect") return <Setup title="Google needs you to sign in again" action={<Connect text="Reconnect Google" />}><p>The connection has ended. This also happens after the Kliqbaits password changes.</p></Setup>;
  if (data.state === "no_site") return <Setup title="Your site isn't in this Google account" action={<Connect text="Use another account" />}><p>The connected account has no Search Console property for this site. Sign in with the one that does, or add the site in Search Console first.</p></Setup>;
  if (data.state !== "ready") return <Setup title="Google didn't answer" action={<button className="primary" onClick={reload}>Try again</button>}><p>If this keeps happening, check that the Search Console API is turned on in the Google Cloud project.</p></Setup>;
  const t = data.total, was = data.before, all = t.clicks + data.discover + data.news, rows = by === "pages" ? data.pages : by === "near" ? near : data.words;
  return <><Figures items={[["Clicks from search", num.format(t.clicks), <Change now={t.clicks} before={was.clicks} />], ["Times shown", num.format(t.shown), <Change now={t.shown} before={was.shown} />], ["Clicked when shown", share(t.clicks, t.shown)], ["Average position", place(t.position)]]} />
    {data.discover + data.news > 0 && <Ranked title="Where on Google" unit="Clicks" items={[["Search", t.clicks], ["Discover", data.discover], ["Google News", data.news]].map(([k, n]) => ({ key: k as string, label: <span>{k}</span>, n: n as number })).filter(x => x.n).sort((a, b) => b.n - a.n)} total={all} empty="" />}
    <div className="sec"><Choice label="Show" value={by} onChange={setBy} options={[["words", "Words"], ["near", "Nearly on top"], ["pages", "Pages"]]} />
      {by === "near" && <p className="lede">Shown often, but just below the first results. A clearer headline or an update can lift these.</p>}
      {!rows.length ? <Empty>{by === "near" ? "No words sit just below the top in this period." : "Google has nothing for this period yet."}</Empty>
        : <Table key={by} first={by === "pages" ? "Page" : "Search"} rows={rows} limit={20} label={(w: Word) => by === "pages" ? <a href={pageLink(w.name)}><PageName name={w.name} /></a> : w.name} file={"kliqbaits-search-" + by} columns={[{ head: "Clicks", cell: w => <b>{num.format(w.clicks)}</b>, by: w => w.clicks }, { head: "Shown", cell: w => num.format(w.shown), by: w => w.shown }, { head: "Clicked", cell: w => share(w.clicks, w.shown), wide: true, by: w => w.shown ? w.clicks / w.shown : null }, { head: "Position", cell: w => place(w.position), by: w => w.position }]} />}</div>
    <p className="foot">From Google Search Console, {day(data.from)} to {day(data.to)}. Google finishes its figures two to three days late, and hides words that only a few people searched for.</p></>;
}

// Alerts on this device
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export function DeviceAlerts() {
  const [state, set] = useState<"asking" | "unable" | "off" | "on" | "blocked">("asking"), [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string>();
  const phone = /iPhone|iPad|Android/.test(navigator.userAgent), apple = /iPhone|iPad/.test(navigator.userAgent), here = phone ? "this phone" : "this computer";
  useEffect(() => {
    if (SAMPLE) return set("off"); if (!canPush()) return set("unable"); if (Notification.permission === "denied") return set("blocked");
    navigator.serviceWorker.getRegistration().then(r => r?.pushManager.getSubscription()).then(s => set(s ? "on" : "off"), () => set("off"));
  }, []);
  const on = async () => {
    if (SAMPLE) return setWrong("This is sample data, so alerts can't be turned on."); setBusy(true); setWrong(undefined);
    let made: PushSubscription | undefined;
    try {
      if (await Notification.requestPermission() !== "granted") { set(Notification.permission === "denied" ? "blocked" : "off"); return; }
      const { key } = await api<{ key: string }>("push"); await navigator.serviceWorker.register("/sw.js"); const reg = await navigator.serviceWorker.ready;
      made = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api("push", { method: "POST", body: JSON.stringify({ endpoint: made.endpoint }) }); set("on");
    } catch (e) { await made?.unsubscribe().catch(() => {}); setWrong(e instanceof ApiError ? problem(e.code) : "This browser couldn't sign up for alerts. Try again, or use another browser."); } finally { setBusy(false); }
  };
  const off = async () => {
    setBusy(true); try { const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); if (s) { await api("push", { method: "DELETE", body: JSON.stringify({ endpoint: s.endpoint }) }); await s.unsubscribe(); } set("off"); } catch { setWrong("That didn't work. Try again."); } finally { setBusy(false); }
  };
  if (state === "asking") return null;
  return <div className="device">{state === "on" ? <Bell /> : <BellOff />}<div><strong>{state === "on" ? `Alerts are on for ${here}` : `Get alerts on ${here}`}</strong>
    <p>{state === "unable" ? apple ? "In Safari, tap Share, then Add to Home Screen. Open Kliqbaits from there and turn alerts on here." : "This browser can't receive alerts. Chrome, Edge, Firefox and Safari can." : state === "blocked" ? "Notifications for Kliqbaits are blocked. Allow them in your browser's settings for this site, then reload." : state === "on" ? "They arrive even when Kliqbaits is closed." : "A story taking off, a site going quiet, and your week each Monday."}</p>{wrong && <p className="wrong" role="alert">{wrong}</p>}</div>
    {state === "off" && <button className="primary" disabled={busy} onClick={() => void on()}>{busy ? "Turning on" : "Turn on"}</button>}{state === "on" && <button className="plain" disabled={busy} onClick={() => void off()}>Turn off</button>}</div>;
}

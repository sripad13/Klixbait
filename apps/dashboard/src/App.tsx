import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Activity, ArrowUpRight, Bot, ChartNoAxesColumn, ChevronDown, CircleUser, Ellipsis, FileText, Gamepad2, History, LogOut, Moon, Newspaper, Radio, Route, Scale, Search, Send, Share2, Sun, Target, Users } from "lucide-react";
import { api, ApiError, getMe, minutesEast, SAMPLE, useApi, useReport, useVisitors, type Alert, type Me, type Note, type Report, type Shared, type Site } from "./data";
import { recall, remember, useDark } from "./prefs";
import { hasImported, shownNotes, shownSeries, Trend, type Metric } from "./Trend";
import { Notes } from "./Notes";
import { Change, Choice, length, num, pageLink, places, plain, problem, Ranked, share, sources, Waiting, type Item } from "./ui";
import { Panels } from "./Panels";
import { Titles, useLabel } from "./PageName";
import { AudienceView, CompareView, GamesView, GoalsView, HealthView, PagesView, SharingView, SourcesView } from "./views";
import { readers, SearchView, StoriesView } from "./signals";
import { AccountView, AddSite, SignIn } from "./Account";
import { HistoryView } from "./History";
import { PostsView } from "./Posts";
import { Allow, AssistantsView } from "./Assistants";
import PageView from "./PageView";
import { against, isPeriod, PeriodPick, within, type Period } from "./Period";
import logo from "/icon.svg";

const Landing = lazy(() => import("./Landing"));
const Live = lazy(() => import("./Live"));
const Realtime = lazy(() => import("./realtime/Realtime"));
const VIEWS = { overview: "Overview", realtime: "Live", pages: "Pages", stories: "Stories", games: "Games", goals: "Goals", sources: "Sources", posts: "Posts", search: "Search", audience: "Audience", compare: "Compare", health: "Health", sharing: "Sharing", history: "History", assistants: "Ask AI", account: "Account", more: "More" } as const;
type View = keyof typeof VIEWS;
const ICONS: Record<View, typeof Radio> = { overview: ChartNoAxesColumn, realtime: Radio, pages: FileText, stories: Newspaper, search: Search, games: Gamepad2, goals: Target, sources: Route, audience: Users, compare: Scale, health: Activity, sharing: Share2, history: History, posts: Send, assistants: Bot, account: CircleUser, more: Ellipsis };
const ABOUT: Partial<Record<View, string>> = { goals: "What you want visitors to do, and which sources bring them", pages: "Every page, how far people read it, and its heatmap", games: "Starts, finishes, replays and shares", sources: "Where visits come from, with AI assistants", posts: "Which post, message or newsletter brought the readers", assistants: "Ask Claude or ChatGPT about your figures", stories: "How each new story starts, against your usual", search: "What people search for on Google before they open your pages", audience: "Countries, devices, returning readers and suspected bots", compare: "Sections, authors and folders side by side", health: "Alerts, loading speed and broken links", sharing: "A view-only report for a sponsor", history: "Past visits from Google Analytics", account: "Who can sign in, and to what" };
/** Five in the top bar; the rest open from "More", grouped by the question they answer. */
const NAV: View[] = ["overview", "realtime", "pages", "games", "sources"], REST: [string, View[]][] = [["Content", ["stories", "compare", "goals"]], ["Readers", ["posts", "search", "audience"]], ["Site", ["health", "assistants", "sharing", "history", "account"]]], BAR: View[] = ["overview", "realtime", "pages", "games", "more"];
const OLD: Record<string, View> = { traffic: "sources", ai: "sources", content: "pages" };
/** Built on visits alone, so they can show more than three months. */
const YEAR_VIEWS: View[] = ["overview", "pages", "sources", "audience"];
type Place = { /** the page to make a link for */ post?: string; view: View; part?: string; page?: string; share?: string };
function here(): Place {
  const h = location.hash.slice(1); if (h.startsWith("share=")) return { view: "overview", share: h.slice(6) };
  if (h.startsWith("page=")) try { return { view: "pages", page: decodeURIComponent(h.slice(5)) }; } catch { /* not a page */ }
  if (h.startsWith("posts=")) try { return { view: "posts", post: decodeURIComponent(h.slice(6)) }; } catch { /* not a page */ }
  if (h === "bots") return { view: "audience", part: "bots" };
  return { view: Object.hasOwn(VIEWS, h) ? h as View : OLD[h] ?? "overview" };
}

const Kpi = ({ name, children, title }: { name: string; children: ReactNode; title?: string }) => <div title={title}><dt>{name}</dt><dd>{children}</dd></div>;
const HeroList = ({ title, items, go }: { title: string; items: Item[]; go?: string }) => <section><h2>{go ? <a href={go}>{title}</a> : title}</h2><ol>{items.map(i => <li key={i.key}>{i.href ? <a href={i.href}>{i.label}</a> : <span>{i.label}</span>}<b>{num.format(i.n)}</b></li>)}</ol></section>;
/** Why there is no comparison, if there is none. */
function Alone({ r, began, link }: { r: Report; began?: number; link: boolean }) {
  const day = (x: number, more: Intl.DateTimeFormatOptions = {}) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...more }).format(x);
  if (r.unit === "hour" && r.began) return <span>No comparison yet: counting started on {day(r.began)} at {new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(r.began)}</span>;
  if (r.since) return <span>No comparison: your history starts on {day(Date.parse(r.since + "T12:00:00"), { year: "numeric" })}</span>;
  return <span>{began ?? r.began ? `Tracking started on ${day((began ?? r.began)!)}` : "Comparisons start once there is an earlier period"}{link && <>. <a href="#history">Add earlier visits</a></>}</span>;
}
/** Everyone on the site now, over the globe they are on. */
function OnSite({ site }: { site: string }) {
  const people = useVisitors(site, useCallback(() => {}, [])), n = people?.length;
  return <><Suspense fallback={null}><Live people={people} /></Suspense>
    <div className="hero-top"><strong className="count">{n === undefined ? "–" : num.format(n)}</strong><h1><a href="#realtime"><i className={n ? "dot" : "dot off"} />On the site now<ArrowUpRight /></a></h1></div></>;
}
/** The headline: who is here now, then the visits of the chosen period. `site` is missing in a shared report, which has no live map and leads with its visits. */
function Hero({ r, period, setPeriod, site, onError }: { r: Report; period: Period; setPeriod(p: Period): void; site?: Site; onError?(code: string): void }) {
  const [metric, setMetric] = useState<Metric>("visits"), label = useLabel(), t = r.totals, was = r.previous, { began } = shownSeries(r);
  const perVisit = t.visits ? t.views / t.visits : null, before = was.visits ? was.views / was.visits : null, up = t.visits >= was.visits;
  const seen = readers(r), times = (name: string) => r.events.find(e => e.name === name)?.n ?? 0, played = times("game_start");
  const pages = r.pages.slice(0, 6).map(p => ({ key: p.name, label: <span>{label(p.name)}</span>, n: p.n, href: site && pageLink(p.name) }));
  const pick = <PeriodPick value={period} onChange={setPeriod} sentence />;
  const verdict = <p className="verdict">{was.visits ? <b className={up ? "" : "down"}>{up ? "Up" : "Down"} {Math.abs((t.visits - was.visits) / was.visits * 100).toFixed(1)}% on {against(period)}</b> : <Alone r={r} began={began} link={!!site} />}{r.lastYear && <span>{t.visits >= r.lastYear.visits ? "Up" : "Down"} {Math.abs((t.visits - r.lastYear.visits) / r.lastYear.visits * 100).toFixed(0)}% on last year</span>}</p>;
  return <section className={"hero night" + (site ? "" : " alone")}>
    {site ? <OnSite site={site.id} /> : <div className="hero-top"><strong className="count">{num.format(t.visits)}</strong><div className="when"><h1>Visits</h1>{pick}</div>{verdict}</div>}
    {site && <div className="hero-visits"><div className="hero-pill"><span><b>{num.format(t.visits)}</b> {t.visits === 1 ? "visit" : "visits"}</span>{pick}</div>{verdict}</div>}
    <dl className="hero-kpis">
      <Kpi name="Page views">{num.format(t.views)}<Change now={t.views} before={was.views} /></Kpi>
      <Kpi name="Pages per visit">{perVisit === null ? "–" : perVisit.toFixed(1)}<Change now={perVisit} before={before} /></Kpi>
      <Kpi name="Avg time on site" title="From the first to the last page opened. Visits with one page are left out.">{length(t.seconds)}<Change now={t.seconds} before={was.seconds} /></Kpi>
      <Kpi name="Bounce rate" title="Visits that opened one page and did nothing else we count, such as start a game. For a story people came to read, that can be fine.">{share(t.bounces, t.own ?? t.visits)}{(was.own ?? was.visits) > 0 && <small className="was">was {share(was.bounces, was.own ?? was.visits)}</small>}</Kpi>
      {site && <Kpi name="Returning readers" title="Visits from someone who was here before, on the same browser. Readers in Europe aren't counted.">{share(seen.back, seen.all)}<small className="was">{seen.all ? "of visits" : "Counting has just begun"}</small></Kpi>}
      {site && played > 0 && <Kpi name="Games played" title="Every start counts, also a second go by the same person.">{num.format(played)}<small className="was">{share(Math.min(times("game_end"), played), played)} finished</small></Kpi>}
    </dl>
    <div className="hero-lists"><HeroList title="Top pages" items={pages} go={site && "#pages"} /><HeroList title="Top sources" items={sources(r).slice(0, 6)} go={site && "#sources"} /></div>
    {r.series.length > 1 && <div className="hero-chart"><header><h2>{r.unit === "hour" ? "Hour by hour" : r.unit === "month" ? "Month by month" : "Day by day"}</h2><Choice label="Show" value={metric} onChange={setMetric} options={[["visits", "Visits"], ["views", "Page views"]]} /></header>
      {site ? <NotedTrend r={r} metric={metric} site={site.id} onError={onError} /> : <Trend report={r} metric={metric} />}{hasImported(r) && <p className="from-ga"><i />From Google Analytics</p>}</div>}
  </section>;
}
function NotedTrend({ r, metric, site, onError }: { r: Report; metric: Metric; site: string; onError?(code: string): void }) {
  const { data, reload } = useApi<Note[]>("notes?site=" + encodeURIComponent(site), onError), notes = useMemo(() => shownNotes(data ?? [], r), [data, r]);
  return <><Trend report={r} metric={metric} notes={notes} />{r.unit !== "hour" && <Notes site={site} notes={notes} reload={reload} />}</>;
}
/** `change` is there for people who typed the address themselves. */
function Install({ site, change }: { site: Site; change?(): void }) {
  const code = `<script defer src="${location.origin}/k.js" data-site="${site.id}"></script>`; const [copied, setCopied] = useState(false);
  return <div className="notice install"><h2>No visits yet for {site.name}</h2><p>Add this line inside the head of every page. Visits show up here within a few seconds.</p><pre>{code}</pre><button className="primary" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button><a className="plain" href="#history">Import from Google Analytics</a>{change && <button className="plain" onClick={change}>Use a different address</button>}</div>;
}
const Brand = ({ link = true }) => { const inside = <><img src={logo} alt="" width="34" height="34" /><span>Kliqbaits</span></>; return link ? <a className="brand" href="#overview">{inside}</a> : <div className="brand">{inside}</div>; };
function ThemeButton() { const [dark, flip] = useDark(); return <button className="icon" onClick={flip} aria-label={dark ? "Use light colours" : "Use dark colours"} title={dark ? "Light" : "Dark"}>{dark ? <Sun /> : <Moon />}</button>; }

function Login({ first, onDone }: { first?: string; onDone(): void }) {
  const [error, setError] = useState(first), [busy, setBusy] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError(undefined);
    api("login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: new FormData(e.currentTarget).get("password") }) })
      .then(onDone, (x: ApiError) => { setError(x.code); setBusy(false); });
  };
  return <main className="login night"><form onSubmit={submit}><Brand link={false} /><h1>Sign in to your analytics</h1><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required autoFocus aria-describedby="problem" /><p id="problem" role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button></form></main>;
}

function SharedReport({ secret }: { secret: string }) {
  const [period, setPeriod] = useState<Period>("30"), [state, set] = useState<{ period?: Period; data?: Shared; error?: string }>({}), shown = state.period ?? period;
  useEffect(() => { let on = true; api<Shared>(`shared?period=${period}&offset=${minutesEast()}`, { headers: { "x-share": secret } }).then(data => { if (on) set({ period, data }); }, (e: ApiError) => { if (on) set({ error: e.code }); }); return () => { on = false; }; }, [secret, period]);
  return <div className="app"><header className="topbar night"><Brand link={false} /><span className="for">{state.data?.site}</span><div className="tools"><ThemeButton /></div></header><main>{!state.data ? <Waiting error={state.error} what="the report" /> : <Titles value={new Map(state.data.report.pages.map(p => [p.name, p.title]))}><Hero r={state.data.report} period={shown} setPeriod={setPeriod} /><div className="main"><div className="cols"><Ranked title="Countries" unit="Visits" items={places(state.data.report).slice(0, 10)} total={state.data.report.totals.visits} empty="No locations in this period." /><Ranked title="Devices" unit="Visits" items={plain(state.data.report.devices)} total={state.data.report.totals.visits} empty="No devices in this period." /><Ranked title="Websites" unit="Visits" items={plain(state.data.report.sites)} total={state.data.report.totals.visits} empty="One website." /></div><p className="foot">A view-only report made for {state.data.name}. Counted by Kliqbaits without cookies.</p></div></Titles>}</main></div>;
}

function MoreMenu({ view, fresh }: { view: View; fresh: boolean }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), inside = REST.some(([, l]) => l.includes(view));
  useEffect(() => {
    if (!open) return; const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } }, shut = () => setOpen(false);
    addEventListener("pointerdown", out); addEventListener("focusin", out); addEventListener("keydown", key); addEventListener("hashchange", shut); return () => { removeEventListener("pointerdown", out); removeEventListener("focusin", out); removeEventListener("keydown", key); removeEventListener("hashchange", shut); };
  }, [open]);
  return <div className="menu" ref={box}><button type="button" aria-expanded={open} aria-current={inside ? "true" : undefined} onClick={() => setOpen(!open)}>More{fresh && <i className="new" aria-label="New alerts" />}<ChevronDown /></button>
    {open && <div className="menu-list">{REST.map(([title, views]) => <section key={title}><h2>{title}</h2>{views.map(v => { const Icon = ICONS[v]; return <a key={v} href={"#" + v} aria-current={v === view ? "page" : undefined} onClick={() => setOpen(false)}><Icon /><span><strong>{VIEWS[v]}{v === "health" && fresh && <i className="new" aria-label="New alerts" />}</strong><small>{ABOUT[v]}</small></span></a>; })}</section>)}</div>}</div>;
}
function Shell({ me, onError, onChange, onSignOut }: { me: Me; onError(code: string): void; onChange(): void; onSignOut(): void }) {
  const { sites } = me;
  const [place, setPlace] = useState(here), [chosen, choose] = useState<Period>(() => { const p = recall("days") ?? ""; return isPeriod(p) ? p : "30"; }), [siteId, chooseSite] = useState(() => sites.find(s => s.id === recall("site"))?.id ?? sites[0]!.id);
  const setPeriod = (p: Period) => { remember("days", p); choose(p); }, setSiteId = (id: string) => { remember("site", id); chooseSite(id); if (place.page) location.hash = "pages"; };
  const site = sites.find(s => s.id === siteId)!, { view, page } = place, year = YEAR_VIEWS.includes(view) && page === undefined, period = year ? chosen : within(chosen);
  useEffect(() => { const f = () => { const p = here(); setPlace(p); if (!p.part) scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const { report, stale, error, retry } = useReport(siteId, period, onError), { data: alerts } = useApi<Alert[]>("alerts?site=" + encodeURIComponent(siteId), onError);
  const newest = alerts?.[0]?.at ?? 0, [seen, setSeen] = useState(() => Number(recall("alerts")) || 0), fresh = newest > seen;
  useEffect(() => { if (view === "health" && newest > seen) { remember("alerts", String(newest)); setSeen(newest); } }, [view, newest, seen]);
  // The section grows into place as its figures load, so the page follows it for a moment.
  useEffect(() => { if (!place.part || !report) return; const go = () => document.getElementById(place.part!)?.scrollIntoView(); go(); const t = [200, 700].map(ms => setTimeout(go, ms)); return () => t.forEach(clearTimeout); }, [place, !report]);
  // Imported days don't show that the line of code works, so until a visit is counted here the code stays in view.
  const never = !SAMPLE && report?.began === null;
  const r = report ?? stale, titles = useMemo(() => new Map(r?.pages.map(p => [p.name, p.title])), [r]);
  if (view === "realtime") return <Suspense fallback={<div className="loading">Loading the map</div>}><Realtime site={site.name} siteId={site.id} onBack={() => { location.hash = "overview"; }} onError={onError} /></Suspense>;
  const link = (v: View, current: boolean) => { const Icon = ICONS[v]; return <a key={v} href={"#" + v} aria-current={current ? "page" : undefined}><Icon /><span>{VIEWS[v]}</span>{fresh && (v === "health" || v === "more") && <i className="new" aria-label="New alerts" />}</a>; };
  const props = { site: siteId, period, r: r!, onError }, body = () => {
    if (view === "more") return <ul className="more-list">{(["sources", "posts", "stories", "goals", "search", "audience", "compare", "health", "assistants", "sharing", "history", "account"] as View[]).map(v => { const Icon = ICONS[v]; return <li key={v}><a href={"#" + v}><Icon /><span><strong>{VIEWS[v]}{v === "health" && fresh && <i className="new" aria-label="New alerts" />}</strong><small>{ABOUT[v]}</small></span></a></li>; })}{!SAMPLE && <li><button onClick={onSignOut}><LogOut /><span><strong>Sign out</strong></span></button></li>}</ul>;
    if (view === "account") return <AccountView me={me} onError={onError} onChange={onChange} onSignOut={onSignOut} />;
    if (view === "assistants") return <AssistantsView onError={onError} />;
    if (view === "sharing") return <SharingView {...props} />;
    if (view === "history") return <HistoryView key={siteId} site={siteId} onError={onError} onDone={retry} />;
    if (page !== undefined) return <PageView key={siteId + page} site={siteId} period={period} name={page} onError={onError} pick={<PeriodPick value={period} onChange={setPeriod} long={false} />} />;
    if (!r) return <Waiting error={error} retry={retry} what="your report" />;
    if (never) return <Install site={site} change={me.owner ? undefined : () => void api("site", { method: "DELETE" }).then(onChange, (e: ApiError) => onError(e.code))} />;
    switch (view) {
      case "pages": return <PagesView {...props} />; case "stories": return <StoriesView {...props} />; case "search": return <SearchView {...props} />; case "games": return <GamesView {...props} />; case "posts": return <PostsView {...props} first={place.post} />; case "goals": return <GoalsView {...props} />; case "sources": return <SourcesView {...props} />;
      case "audience": return <AudienceView {...props} />; case "compare": return <CompareView {...props} />; case "health": return <HealthView {...props} alerts={alerts} />; default: return <Panels r={r} site={siteId} period={period} alerts={alerts} onError={onError} />;
    }
  };
  const hero = view === "overview" && !!r && !never;
  return <Titles value={titles}><div className="app">
    <header className="topbar night"><Brand />
      <div className="site">{sites.length > 1 ? <><select aria-label="Website" value={siteId} onChange={e => setSiteId(e.target.value)}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown /></> : <span>{site.name}</span>}</div>
      <nav className="full" aria-label="Reports">{NAV.map(v => link(v, v === view))}<MoreMenu view={view} fresh={fresh} /></nav>
      <div className="tools">{SAMPLE && <span className="sample">Sample data</span>}<ThemeButton />{!SAMPLE && <button className="icon out" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut /></button>}</div>
    </header>
    <nav className="bar night" aria-label="Reports">{BAR.map(v => link(v, v === view || (v === "more" && !BAR.includes(view))))}</nav>
    <main aria-busy={!report} className={report || !r ? undefined : "stale"}>
      {hero && <Hero r={r} period={period} setPeriod={setPeriod} site={site} onError={onError} />}
      <div className="main">
        {!hero && page === undefined && <div className="title"><div><h1>{VIEWS[view]}</h1>{ABOUT[view] && <p>{ABOUT[view]}</p>}</div>{view !== "more" && view !== "sharing" && view !== "assistants" && view !== "history" && view !== "account" && <PeriodPick value={period} onChange={setPeriod} long={year} />}</div>}
        {body()}
      </div>
    </main>
  </div></Titles>;
}

/** What a signed-out visitor asked for: the front page, or a way in. An address inside the dashboard asks to sign in first. */
function Door({ onDone, error, asked }: { onDone(): void; error?: string; /** an assistant is waiting for an answer */ asked?: boolean }) {
  const [hash, setHash] = useState(() => location.hash.slice(1)); useEffect(() => { const f = () => { setHash(location.hash.slice(1)); if (/^(login|signup|owner)/.test(location.hash.slice(1))) scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const done = () => { location.hash = "overview"; onDone(); };
  if (hash === "owner" || error === "not_configured") return <Login first={error} onDone={done} />;
  if (asked && hash !== "signup" && !hash.startsWith("login=")) return <SignIn up={false} first={error} onDone={done} note={<>Sign in, then decide what the assistant may see. <a href="#owner">Owner login</a></>} />;
  if (hash === "signup" || hash.startsWith("login") || Object.hasOwn(VIEWS, hash) || hash.startsWith("page=")) return <SignIn up={hash === "signup"} first={hash.startsWith("login=") ? hash.slice(6) : error} onDone={done} />;
  return <Suspense fallback={<div className="loading night">Loading</div>}><Landing /></Suspense>;
}

/** What an assistant asks for, from the address. */
const asks = () => { const h = location.hash.slice(1); if (!h.startsWith("allow=")) return undefined; try { return decodeURIComponent(h.slice(6)); } catch { return undefined; } };
export default function App() {
  // The front page shows at once to anyone who wasn't signed in here before, while the server is asked.
  const [ask, setAsk] = useState(asks), [secret, setSecret] = useState(() => here().share), [me, setMe] = useState<Me>(), [gate, setGate] = useState<{ error?: string } | undefined>(() => SAMPLE ? /^#?($|login|signup|owner)/.test(location.hash) ? {} : undefined : recall("in") ? undefined : {});
  useEffect(() => { const f = () => { setSecret(here().share); setAsk(old => asks() ?? old); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const load = useCallback(() => { getMe().then(m => { remember("in", "1"); setMe(m); setGate(undefined); }, (e: ApiError) => { setMe(undefined); setGate({ error: e.code === "signed_out" ? undefined : e.code }); }); }, []);
  useEffect(() => { if (!secret && !(SAMPLE && gate)) load(); }, [load, secret]);
  const onError = useCallback((code: string) => { if (code === "signed_out") { remember("in", ""); setMe(undefined); setGate({}); } }, []);
  const out = () => { const left = () => { remember("in", ""); location.hash = ""; setMe(undefined); setGate({}); }; if (SAMPLE) return left(); void api("logout", { method: "POST" }).then(left, () => {}); };
  if (secret) return <SharedReport secret={secret} />;
  if (gate) return <Door onDone={load} error={gate.error} asked={ask !== undefined} />;
  if (!me) return <div className="loading">Loading</div>;
  if (ask !== undefined) return <Allow ask={ask} onDone={() => { setAsk(undefined); location.hash = "overview"; }} />;
  if (!me.sites.length) return <AddSite me={me} onDone={load} onSignOut={out} />;
  return <Shell key={me.sites[0]!.id} me={me} onError={onError} onChange={load} onSignOut={out} />;
}

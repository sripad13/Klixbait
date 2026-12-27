import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, ChartNoAxesColumn, ChevronsUpDown, Ellipsis, FileText, Gamepad2, LogOut, Moon, Radio, Route, Scale, Share2, Sun, Target, Users } from "lucide-react";
import { api, ApiError, getSites, minutesEast, SAMPLE, useApi, useReport, type Alert, type Note, type Report, type Shared, type Site } from "./data";
import { recall, remember, useDark } from "./prefs";
import { shownNotes, shownSeries, Trend, type Metric } from "./Trend";
import { Notes } from "./Notes";
import { Change, Choice, length, linked, num, places, plain, problem, Ranked, Section, share, sources, Waiting } from "./ui";
import { AudienceView, CompareView, GamesView, GoalsView, HealthView, PagesView, SharingView, SourcesView } from "./views";
import PageView from "./PageView";
import logo from "/icon.svg";

const Live = lazy(() => import("./Live"));
const Realtime = lazy(() => import("./realtime/Realtime"));
const VIEWS = { overview: "Overview", realtime: "Live", pages: "Pages", games: "Games", goals: "Goals", sources: "Sources", audience: "Audience", compare: "Compare", health: "Health", sharing: "Sharing", more: "More" } as const;
type View = keyof typeof VIEWS;
const ICONS: Record<View, typeof Radio> = { overview: ChartNoAxesColumn, realtime: Radio, pages: FileText, games: Gamepad2, goals: Target, sources: Route, audience: Users, compare: Scale, health: Activity, sharing: Share2, more: Ellipsis };
const ABOUT: Partial<Record<View, string>> = { goals: "What you want visitors to do, and who does it", sources: "Where visits come from, with AI assistants", audience: "Countries, devices and browsers", compare: "Sections, authors and folders side by side", health: "Alerts, loading speed and broken links", sharing: "A view-only report for a sponsor" };
const GROUPS: View[][] = [["overview", "realtime"], ["pages", "games", "goals"], ["sources", "audience", "compare"], ["health", "sharing"]], BAR: View[] = ["overview", "realtime", "pages", "games", "more"];
const OLD: Record<string, View> = { traffic: "sources", ai: "sources", content: "pages" };
const SHORT = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "90 days"]] as const, RANGES = [...SHORT, [365, "12 months"]] as const;
/** Reading details are kept for 90 days, so only views built on visits offer the year. */
const YEAR_VIEWS: View[] = ["overview", "pages", "sources", "audience"];
const periodName = (days: number) => days === 1 ? "24 hours" : days === 365 ? "12 months" : `${days} days`;
type Place = { view: View; page?: string; share?: string };
function here(): Place {
  const h = location.hash.slice(1); if (h.startsWith("share=")) return { view: "overview", share: h.slice(6) };
  if (h.startsWith("page=")) try { return { view: "pages", page: decodeURIComponent(h.slice(5)) }; } catch { /* not a page */ }
  return { view: Object.hasOwn(VIEWS, h) ? h as View : OLD[h] ?? "overview" };
}

/** `site` is missing in a shared report, which has no live map and no links to the rest. */
function Overview({ r, days, site, onError }: { r: Report; days: number; site?: Site; onError?(code: string): void }) {
  const [metric, setMetric] = useState<Metric>("visits"), t = r.totals, was = r.previous, { began } = shownSeries(r);
  const perVisit = t.visits ? t.views / t.visits : null, before = was.visits ? was.views / was.visits : null, day = (x: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(x);
  return <>
    <section className={"sky" + (site ? "" : " alone")}>
      <div className="headline"><h2>Visits</h2><strong>{num.format(t.visits)}</strong><p><Change now={t.visits} before={was.visits} />{was.visits ? `against ${days === 365 ? "the year" : `the ${periodName(days)}`} before` : began ? `since tracking started on ${day(began)}` : `in the last ${periodName(days)}`}</p>{r.lastYear && <p><Change now={t.visits} before={r.lastYear.visits} />against the same days last year</p>}</div>
      {site && <Suspense fallback={null}><Live site={site.id} /></Suspense>}
    </section>
    <dl className="figures">
      <div><dt>Page views</dt><dd>{num.format(t.views)}<Change now={t.views} before={was.views} /></dd></div>
      <div><dt>Pages per visit</dt><dd>{perVisit === null ? "–" : perVisit.toFixed(1)}<Change now={perVisit} before={before} /></dd></div>
      <div title="From the first to the last page opened. Visits with one page are left out."><dt>Time on site</dt><dd>{length(t.seconds)}<Change now={t.seconds} before={was.seconds} /></dd></div>
      <div title="Visits that opened one page and did nothing else we count, such as start a game. For a story people came to read, that can be fine."><dt>Bounce rate</dt><dd>{share(t.bounces, t.visits)}{was.visits > 0 && <small className="was">was {share(was.bounces, was.visits)}</small>}</dd></div>
    </dl>
    <Section title={r.unit === "hour" ? "Hour by hour" : r.unit === "month" ? "Month by month" : "Day by day"} aside={<Choice label="Show" value={metric} onChange={setMetric} options={[["visits", "Visits"], ["views", "Page views"]]} />}>{site ? <NotedTrend r={r} metric={metric} site={site.id} onError={onError} /> : <Trend report={r} metric={metric} />}</Section>
    <div className="cols">
      <Ranked title="Top pages" unit="Views" items={(site ? linked : plain)(r.pages).slice(0, 7)} more={site && ["#pages", "All pages and heatmaps"]} empty="No page views in this period." />
      <Ranked title="Top sources" unit="Visits" items={sources(r).slice(0, 7)} total={t.visits} more={site && ["#sources", "All sources"]} empty="No visits in this period." />
      <Ranked title="Countries" unit="Visits" items={places(r).slice(0, 7)} total={t.visits} more={site && ["#audience", "The whole audience"]} empty="No locations in this period." />
    </div>
    {r.sites.length > 1 && <div className="cols"><Ranked title="Websites" unit="Visits" items={plain(r.sites)} total={t.visits} empty="" /></div>}
  </>;
}

function NotedTrend({ r, metric, site, onError }: { r: Report; metric: Metric; site: string; onError?(code: string): void }) {
  const { data, reload } = useApi<Note[]>("notes?site=" + encodeURIComponent(site), onError), notes = useMemo(() => shownNotes(data ?? [], r), [data, r]);
  return <><Trend report={r} metric={metric} notes={notes} />{r.unit !== "hour" && <Notes site={site} notes={notes} reload={reload} />}</>;
}
function Install({ site }: { site: Site }) {
  const code = `<script defer src="${location.origin}/k.js" data-site="${site.id}"></script>`; const [copied, setCopied] = useState(false);
  return <div className="notice install"><h2>No visits yet for {site.name}</h2><p>Add this line inside the head of every page. Visits show up here within a few seconds.</p><pre>{code}</pre><button className="primary" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button></div>;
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
  return <main className="login"><form onSubmit={submit}><Brand link={false} /><h1>Sign in to your analytics</h1><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required autoFocus aria-describedby="problem" /><p id="problem" role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button></form></main>;
}

function SharedReport({ secret }: { secret: string }) {
  const [days, setDays] = useState(30), [state, set] = useState<{ data?: Shared; error?: string }>({});
  useEffect(() => { let on = true; api<Shared>(`shared?days=${days}&offset=${minutesEast()}`, { headers: { "x-share": secret } }).then(data => { if (on) set({ data }); }, (e: ApiError) => { if (on) set({ error: e.code }); }); return () => { on = false; }; }, [secret, days]);
  return <div className="app solo"><main className="main"><header className="shared"><Brand link={false} /><ThemeButton /></header>{!state.data ? <Waiting error={state.error} what="the report" /> : <><div className="title"><h1>{state.data.site}</h1><Choice label="Period" value={days} onChange={setDays} options={RANGES} /></div><Overview r={state.data.report} days={days} /><p className="foot">A view-only report made for {state.data.name}. Counted by Kliqbaits without cookies.</p></>}</main></div>;
}

function Shell({ sites, onError, onSignOut }: { sites: Site[]; onError(code: string): void; onSignOut(): void }) {
  const [place, setPlace] = useState(here), [chosen, chooseDays] = useState(() => RANGES.find(([d]) => String(d) === recall("days"))?.[0] as number ?? 30), [siteId, chooseSite] = useState(() => sites.find(s => s.id === recall("site"))?.id ?? sites[0]!.id);
  const setDays = (d: number) => { remember("days", String(d)); chooseDays(d); }, setSiteId = (id: string) => { remember("site", id); chooseSite(id); if (place.page) location.hash = "pages"; };
  const site = sites.find(s => s.id === siteId)!, { view, page } = place, year = YEAR_VIEWS.includes(view) && page === undefined, days = chosen === 365 && !year ? 90 : chosen;
  useEffect(() => { const f = () => { setPlace(here()); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const { report, stale, error, retry } = useReport(siteId, days, onError), { data: alerts } = useApi<Alert[]>("alerts?site=" + encodeURIComponent(siteId), onError);
  const newest = alerts?.[0]?.at ?? 0, [seen, setSeen] = useState(() => Number(recall("alerts")) || 0), fresh = newest > seen;
  useEffect(() => { if (view === "health" && newest > seen) { remember("alerts", String(newest)); setSeen(newest); } }, [view, newest, seen]);
  const never = useMemo(() => !SAMPLE && days === 90 && report && !report.totals.visits && !report.previous.visits, [report, days]);
  if (view === "realtime") return <Suspense fallback={<div className="loading">Loading the map</div>}><Realtime site={site.name} siteId={site.id} onBack={() => { location.hash = "overview"; }} onError={onError} /></Suspense>;
  const r = report ?? stale, link = (v: View, current: boolean) => { const Icon = ICONS[v]; return <a key={v} href={"#" + v} aria-current={current ? "page" : undefined}><Icon /><span>{VIEWS[v]}</span>{fresh && (v === "health" || v === "more") && <i className="new" aria-label="New alerts" />}</a>; };
  const props = { site: siteId, days, r: r!, onError }, body = () => {
    if (view === "more") return <ul className="more-list">{(["goals", "sources", "audience", "compare", "health", "sharing"] as View[]).map(v => { const Icon = ICONS[v]; return <li key={v}><a href={"#" + v}><Icon /><span><strong>{VIEWS[v]}{v === "health" && fresh && <i className="new" aria-label="New alerts" />}</strong><small>{ABOUT[v]}</small></span></a></li>; })}{!SAMPLE && <li><button onClick={onSignOut}><LogOut /><span><strong>Sign out</strong></span></button></li>}</ul>;
    if (view === "sharing") return <SharingView {...props} />;
    if (page !== undefined) return <PageView key={siteId + page} site={siteId} days={days} name={page} onError={onError} />;
    if (!r) return <Waiting error={error} retry={retry} what="your report" />;
    if (never || (!SAMPLE && !r.totals.visits && !r.previous.visits && view === "overview")) return <Install site={site} />;
    switch (view) {
      case "pages": return <PagesView {...props} />; case "games": return <GamesView {...props} />; case "goals": return <GoalsView {...props} />; case "sources": return <SourcesView {...props} />;
      case "audience": return <AudienceView {...props} />; case "compare": return <CompareView {...props} />; case "health": return <HealthView {...props} alerts={alerts} />; default: return <Overview r={r} days={days} site={site} onError={onError} />;
    }
  };
  return <div className="app">
    <header className="rail"><Brand />
      <div className="site">{sites.length > 1 ? <><select aria-label="Website" value={siteId} onChange={e => setSiteId(e.target.value)}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronsUpDown /></> : <span>{site.name}</span>}</div>
      <nav className="full" aria-label="Reports">{GROUPS.map(g => <div key={g[0]}>{g.map(v => link(v, v === view))}</div>)}</nav>
      <div className="rail-end">{SAMPLE && <span className="sample">Sample data</span>}<ThemeButton />{!SAMPLE && <button className="icon out" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut /></button>}</div>
    </header>
    <nav className="bar" aria-label="Reports">{BAR.map(v => link(v, v === view || (v === "more" && !BAR.includes(view))))}</nav>
    <main className="main" aria-busy={!report}>
      <div className="title"><h1>{VIEWS[view]}</h1>{view !== "more" && view !== "sharing" && <Choice label="Period" value={days} onChange={setDays} options={year ? RANGES : SHORT} />}</div>
      <div className={report || !r ? undefined : "stale"}>{body()}</div>
    </main>
  </div>;
}

export default function App() {
  const [secret, setSecret] = useState(() => here().share), [sites, setSites] = useState<Site[]>(), [gate, setGate] = useState<{ error?: string }>();
  useEffect(() => { const f = () => setSecret(here().share); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const load = useCallback(() => { getSites().then(s => { setSites(s); setGate(undefined); }, (e: ApiError) => setGate({ error: e.code === "signed_out" ? undefined : e.code })); }, []);
  useEffect(() => { if (!secret) load(); }, [load, secret]);
  const onError = useCallback((code: string) => { if (code === "signed_out") { setSites(undefined); setGate({}); } }, []);
  if (secret) return <SharedReport secret={secret} />;
  if (gate) return <Login first={gate.error} onDone={load} />;
  if (!sites) return <div className="loading">Loading</div>;
  return <Shell sites={sites} onError={onError} onSignOut={() => { void api("logout", { method: "POST" }).then(() => { setSites(undefined); setGate({}); }, () => {}); }} />;
}

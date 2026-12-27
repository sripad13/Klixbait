import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, ChartNoAxesColumn, ChevronsUpDown, Ellipsis, FileText, Gamepad2, LogOut, Moon, Radio, Route, Scale, Share2, Sun, Target, Users } from "lucide-react";
import { api, ApiError, getSites, minutesEast, SAMPLE, useApi, useReport, type Alert, type Report, type Shared, type Site } from "./data";
import { recall, remember, useDark } from "./prefs";
import { shownSeries, Trend, type Metric } from "./Trend";
import { Change, Choice, length, linked, num, places, plain, problem, Ranked, Section, sources, Waiting } from "./ui";
import { AudienceView, CompareView, GamesView, GoalsView, HealthView, PagesView, SharingView, SourcesView } from "./views";
import PageView from "./PageView";

const Live = lazy(() => import("./Live"));
const Realtime = lazy(() => import("./realtime/Realtime"));
const VIEWS = { overview: "Overview", realtime: "Live", pages: "Pages", games: "Games", goals: "Goals", sources: "Sources", audience: "Audience", compare: "Compare", health: "Health", sharing: "Sharing", more: "More" } as const;
type View = keyof typeof VIEWS;
const ICONS: Record<View, typeof Radio> = { overview: ChartNoAxesColumn, realtime: Radio, pages: FileText, games: Gamepad2, goals: Target, sources: Route, audience: Users, compare: Scale, health: Activity, sharing: Share2, more: Ellipsis };
const ABOUT: Partial<Record<View, string>> = { goals: "What you want visitors to do, and who does it", sources: "Where visits come from, with AI assistants", audience: "Countries, devices and browsers", compare: "Sections, authors and folders side by side", health: "Alerts, loading speed and broken links", sharing: "A view-only report for a sponsor" };
const GROUPS: View[][] = [["overview", "realtime"], ["pages", "games", "goals"], ["sources", "audience", "compare"], ["health", "sharing"]], BAR: View[] = ["overview", "realtime", "pages", "games", "more"];
const OLD: Record<string, View> = { traffic: "sources", ai: "sources", content: "pages" };
const RANGES = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "90 days"]] as const;
type Place = { view: View; page?: string; share?: string };
function here(): Place {
  const h = location.hash.slice(1); if (h.startsWith("share=")) return { view: "overview", share: h.slice(6) };
  if (h.startsWith("page=")) try { return { view: "pages", page: decodeURIComponent(h.slice(5)) }; } catch { /* not a page */ }
  return { view: Object.hasOwn(VIEWS, h) ? h as View : OLD[h] ?? "overview" };
}

/** `site` is missing in a shared report, which has no live map and no links to the rest. */
function Overview({ r, days, site }: { r: Report; days: number; site?: Site }) {
  const [metric, setMetric] = useState<Metric>("visits"), t = r.totals, was = r.previous, { began } = shownSeries(r);
  const perVisit = t.visits ? t.views / t.visits : null, before = was.visits ? was.views / was.visits : null, day = (x: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(x);
  return <>
    <section className={"sky" + (site ? "" : " alone")}>
      <div className="headline"><h2>Visits</h2><strong>{num.format(t.visits)}</strong><p><Change now={t.visits} before={was.visits} />{was.visits ? `against the ${days === 1 ? "24 hours" : `${days} days`} before` : began ? `since tracking started on ${day(began)}` : `in the last ${days === 1 ? "24 hours" : `${days} days`}`}</p></div>
      {site && <Suspense fallback={null}><Live site={site.id} /></Suspense>}
    </section>
    <dl className="figures">
      <div><dt>Page views</dt><dd>{num.format(t.views)}<Change now={t.views} before={was.views} /></dd></div>
      <div><dt>Pages per visit</dt><dd>{perVisit === null ? "–" : perVisit.toFixed(1)}<Change now={perVisit} before={before} /></dd></div>
      <div title="From the first to the last page opened. Visits with one page are left out."><dt>Time on site</dt><dd>{length(t.seconds)}<Change now={t.seconds} before={was.seconds} /></dd></div>
    </dl>
    <Section title={days === 1 ? "Hour by hour" : "Day by day"} aside={<Choice label="Show" value={metric} onChange={setMetric} options={[["visits", "Visits"], ["views", "Page views"]]} />}><Trend report={r} metric={metric} /></Section>
    <div className="cols">
      <Ranked title="Top pages" unit="Views" items={(site ? linked : plain)(r.pages).slice(0, 7)} more={site && ["#pages", "All pages and heatmaps"]} empty="No page views in this period." />
      <Ranked title="Top sources" unit="Visits" items={sources(r).slice(0, 7)} total={t.visits} more={site && ["#sources", "All sources"]} empty="No visits in this period." />
      <Ranked title="Countries" unit="Visits" items={places(r).slice(0, 7)} total={t.visits} more={site && ["#audience", "The whole audience"]} empty="No locations in this period." />
    </div>
    {r.sites.length > 1 && <div className="cols"><Ranked title="Websites" unit="Visits" items={plain(r.sites)} total={t.visits} empty="" /></div>}
  </>;
}

function Install({ site }: { site: Site }) {
  const code = `<script defer src="${location.origin}/k.js" data-site="${site.id}"></script>`; const [copied, setCopied] = useState(false);
  return <div className="notice install"><h2>No visits yet for {site.name}</h2><p>Add this line inside the head of every page. Visits show up here within a few seconds.</p><pre>{code}</pre><button className="primary" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button></div>;
}
const Brand = ({ link = true }) => { const inside = <><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" /><path d="M12.5 9.5v13l10-6.500z" /></svg><span>Kliqbaits</span></>; return link ? <a className="brand" href="#overview">{inside}</a> : <div className="brand">{inside}</div>; };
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
  const [place, setPlace] = useState(here), [days, chooseDays] = useState(() => RANGES.find(([d]) => String(d) === recall("days"))?.[0] as number ?? 30), [siteId, chooseSite] = useState(() => sites.find(s => s.id === recall("site"))?.id ?? sites[0]!.id);
  const setDays = (d: number) => { remember("days", String(d)); chooseDays(d); }, setSiteId = (id: string) => { remember("site", id); chooseSite(id); if (place.page) location.hash = "pages"; };
  const site = sites.find(s => s.id === siteId)!, { view, page } = place;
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
      case "audience": return <AudienceView {...props} />; case "compare": return <CompareView {...props} />; case "health": return <HealthView {...props} alerts={alerts} />; default: return <Overview r={r} days={days} site={site} />;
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
      <div className="title"><h1>{VIEWS[view]}</h1>{view !== "more" && view !== "sharing" && <Choice label="Period" value={days} onChange={setDays} options={RANGES} />}</div>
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

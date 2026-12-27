import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, ChartNoAxesColumn, ChevronsUpDown, ExternalLink, FileText, Globe2, Link2, LogOut, Megaphone, Monitor, Moon, Radio, Route, Search, Smartphone, Sparkles, Sun, Tablet, Users, X } from "lucide-react";
import { api, ApiError, getSites, SAMPLE, useReport, type Report, type Site } from "./data";
import { categories, inCategory, matches } from "./pages";
import { recall, remember, useDark } from "./prefs";
import { shownSeries, Trend, type Metric } from "./Trend";
import { countryName, Flag } from "./realtime/Flag";

const Live = lazy(() => import("./Live"));
const Realtime = lazy(() => import("./realtime/Realtime"));
const PAGES = { overview: "Overview", realtime: "Realtime", traffic: "Traffic", audience: "Audience", content: "Content", ai: "AI traffic" } as const;
type Page = keyof typeof PAGES;
const ICONS = { overview: ChartNoAxesColumn, realtime: Radio, traffic: Route, audience: Users, content: FileText, ai: Sparkles };
const SHORT = { ...PAGES, realtime: "Live", ai: "AI" };
const RANGES: [number, string][] = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "90 days"]];
const pageFromHash = (): Page => { const h = location.hash.slice(1); return Object.hasOwn(PAGES, h) ? h as Page : "overview"; };
const num = new Intl.NumberFormat("en"), short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const length = (s: number | null) => s === null ? "–" : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
const KINDS: Record<string, string> = { search: "Search", direct: "Direct", social: "Social", ai: "AI assistants", referral: "Other sites", campaign: "Campaign links" };

function Change({ now, before }: { now: number | null; before: number | null }) {
  if (!before || now === null) return null;
  const p = (now - before) / before * 100, up = p >= 0;
  return <small className={up ? "" : "down"}>{up ? <ArrowUpRight /> : <ArrowDownRight />}{up ? "+" : ""}{Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1)}%</small>;
}

const KIND_ICON: Record<string, typeof Search> = { search: Search, ai: Sparkles, social: Users, referral: ExternalLink, direct: Link2, campaign: Megaphone };
const DEVICE_ICON: Record<string, typeof Search> = { mobile: Smartphone, desktop: Monitor, tablet: Tablet };
const withIcon = (Icon: typeof Search | undefined, text: string) => <>{Icon && <Icon />}{text}</>;
type Item = { key: string; label: ReactNode; n: number };
function Bars({ title, unit, items, total, empty, limit, more }: { title: string; unit: string; items: Item[]; total?: number; empty: string; limit?: number; more?: Page }) {
  const [all, setAll] = useState(false); const max = Math.max(1, ...items.map(i => i.n)), shown = limit && !all ? items.slice(0, limit) : items;
  return <section className="panel"><div className="head"><h2>{title}</h2>{items.length > 0 && <span className="unit">{unit}</span>}</div>
    {items.length === 0 ? <p className="empty">{empty}</p> : <ul className="bars">{shown.map(i => <li key={i.key}><i style={{ width: `${i.n / max * 100}%` }} /><span>{i.label}</span><b>{num.format(i.n)}</b>{total !== undefined && <small>{total ? (i.n / total * 100).toFixed(i.n / total < 0.0995 ? 1 : 0) : 0}%</small>}</li>)}</ul>}
    {limit && items.length > limit && <button className="more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    {more && items.length > 0 && <a className="more" href={"#" + more}>More in {PAGES[more]}</a>}
  </section>;
}
/** Every page on its own line; the search and the categories only narrow the list and add it up. */
function Pages({ r }: { r: Report }) {
  const [query, setQuery] = useState(""), [chosen, setChosen] = useState<string>();
  const groups = useMemo(() => categories(r.pages), [r]), category = groups.some(g => g.key === chosen) ? chosen : undefined;
  const shown = r.pages.filter(p => inCategory(p.name, category) && matches(p.name, query)), views = shown.reduce((a, p) => a + p.n, 0);
  const narrowed = category !== undefined || query.trim() !== "";
  return <>
    <div className="panel tools"><label className="search"><Search /><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search pages" aria-label="Search pages" />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X /></button>}</label>
    {groups.length > 0 && <div className="cats" role="group" aria-label="Category"><button aria-pressed={!category} onClick={() => setChosen(undefined)}>All</button>{groups.map(g => <button key={g.key} aria-pressed={category === g.key} onClick={() => setChosen(category === g.key ? undefined : g.key)}>{g.label} <b>{short.format(g.n)}</b></button>)}</div>}
    <p className="sum" role="status">{narrowed && shown.length > 0 && <><b>{num.format(views)}</b> {views === 1 ? "view" : "views"} on {num.format(shown.length)} {shown.length === 1 ? "page" : "pages"}, {r.totals.views ? (views / r.totals.views * 100).toFixed(1) : 0}% of all views</>}</p></div>
    <Bars key={category + query} title="Pages" unit="Views" items={plain(shown)} total={r.totals.views} limit={15} empty={narrowed ? "No page matches. Try a shorter word or choose All." : "No page views in this period."} />
  </>;
}
const plain = (list: { name: string; n: number }[]): Item[] => list.map(x => ({ key: x.name, label: x.name, n: x.n }));
const sources = (r: Report): Item[] => r.sources.map(x => ({ key: x.name + x.kind, label: withIcon(KIND_ICON[x.kind ?? "direct"], x.name), n: x.n }));
const places = (r: Report): Item[] => r.countries.map(c => ({ key: c.name, label: <><Flag cc={c.name} />{countryName(c.name)}</>, n: c.n }));
const kinds = (r: Report): Item[] => { const m = new Map<string, number>(); for (const s of r.sources) m.set(s.kind ?? "direct", (m.get(s.kind ?? "direct") ?? 0) + s.n); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: withIcon(KIND_ICON[k], KINDS[k] ?? k), n })); };

function Body({ page, r, site, days }: { page: Exclude<Page, "realtime">; r: Report; site: Site; days: number }) {
  const [metric, setMetric] = useState<Metric>("visits");
  const t = r.totals, ai = r.sources.filter(s => s.kind === "ai"), fromAi = ai.reduce((a, s) => a + s.n, 0);
  const perVisit = t.visits ? t.views / t.visits : null, before = r.previous.visits ? r.previous.views / r.previous.visits : null;
  const { began } = shownSeries(r), day = (x: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(x);
  const chart = <section className="panel main-chart">
    <div className="kpis">
      <button aria-pressed={metric === "visits"} onClick={() => setMetric("visits")}><span>Visits</span><strong>{num.format(t.visits)}</strong><Change now={t.visits} before={r.previous.visits} /></button>
      <button aria-pressed={metric === "views"} onClick={() => setMetric("views")}><span>Page views</span><strong>{num.format(t.views)}</strong><Change now={t.views} before={r.previous.views} /></button>
      <div><span>Pages per visit</span><strong>{perVisit === null ? "–" : perVisit.toFixed(1)}</strong><Change now={perVisit} before={before} /></div>
      <div title="From the first to the last page opened. Visits with one page are left out."><span>Time on site</span><strong>{length(t.seconds)}</strong><Change now={t.seconds} before={r.previous.seconds} /></div>
    </div>
    <Trend report={r} metric={metric} />
    <p className="foot">{began ? `Tracking started on ${day(began)}. Changes show once there is an earlier period to compare with.` : r.previous.visits ? `Changes compare with the ${days === 1 ? "24 hours" : `${days} days`} before.` : "Changes show once there is an earlier period to compare with."}</p>
  </section>;
  if (page === "overview") return <>
    <div className="top">{chart}<Suspense fallback={<div className="panel live" />}><Live site={site.id} /></Suspense></div>
    <div className={"cols" + (r.sites.length > 1 ? " two" : "")}>
      <Bars title="Top sources" unit="Visits" items={sources(r).slice(0, 6)} total={t.visits} more="traffic" empty="No visits in this period." />
      <Bars title="Top pages" unit="Views" items={plain(r.pages).slice(0, 6)} more="content" empty="No page views in this period." />
      <Bars title="Countries" unit="Visits" items={places(r).slice(0, 6)} total={t.visits} more="audience" empty="No locations in this period." />
      {r.sites.length > 1 && <Bars title="Websites" unit="Visits" items={plain(r.sites)} total={t.visits} empty="" />}
    </div>
  </>;
  if (page === "traffic") return <>{chart}<div className="cols two"><Bars title="Kinds of source" unit="Visits" items={kinds(r)} total={t.visits} empty="No visits in this period." /><Bars title="Campaigns" unit="Visits" items={plain(r.campaigns)} limit={8} empty="Add utm_campaign to a link you share, and its visits are counted here." /></div><Bars title="All sources" unit="Visits" items={sources(r)} total={t.visits} limit={15} empty="No visits in this period." /></>;
  if (page === "audience") return <><Bars title="Countries" unit="Visits" items={places(r)} total={t.visits} limit={12} empty="No locations in this period." /><div className="cols two"><Bars title="Devices" unit="Visits" items={r.devices.map(d => ({ key: d.name, label: withIcon(DEVICE_ICON[d.name], d.name[0]!.toUpperCase() + d.name.slice(1)), n: d.n }))} total={t.visits} empty="No devices in this period." /><Bars title="Browsers" unit="Visits" items={plain(r.browsers)} total={t.visits} empty="No browsers in this period." /></div><p className="foot">Kliqbaits doesn't store IP addresses. City is kept for 24 hours for the live map, then deleted; only the country stays.</p></>;
  if (page === "content") return <><Pages r={r} /><div className="cols two"><Bars title="First page of the visit" unit="Visits" items={plain(r.entries)} total={t.visits} limit={8} empty="No visits in this period." /><Bars title="Events" unit="Times" items={plain(r.events)} limit={8} empty="Call klixbait.track(&quot;signup&quot;) on your site to count an action here." /></div></>;
  return <><section className="panel lead"><strong>{num.format(fromAi)}</strong><p>visits came from AI assistants, {t.visits ? (fromAi / t.visits * 100).toFixed(1) : 0}% of all visits in this period.</p></section><Bars title="Assistants" unit="Visits" items={plain(ai)} total={fromAi} empty="No one has arrived from an AI assistant in this period." /><p className="foot">This counts people who clicked a link in an assistant's answer. Being quoted without a click can't be seen from your site.</p></>;
}

function Install({ site }: { site: Site }) {
  const code = `<script defer src="${location.origin}/k.js" data-site="${site.id}"></script>`; const [copied, setCopied] = useState(false);
  return <section className="panel install"><h2>No visits yet for {site.name}</h2><p>Add this line inside the head of every page. Visits show up here within a few seconds.</p><pre>{code}</pre><button className="primary" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button></section>;
}

const PROBLEMS: Record<string, string> = {
  wrong_password: "That password isn't right.", too_many: "Too many tries. Wait a minute, then try again.", offline: "Can't reach Kliqbaits. Check your connection and try again.",
  not_configured: "No password is set yet. In Cloudflare, open klixbait-ingest, go to Settings, Variables and Secrets, and add a secret called DASHBOARD_PASSWORD with at least 12 characters.",
};
const problem = (code: string) => PROBLEMS[code] ?? "Something went wrong on the server. Try again.";
const Brand = () => <a className="brand" href="#overview"><span className="brand-symbol"><span /></span><span>Kliqbaits</span></a>;

function Login({ first, onDone }: { first?: string; onDone(): void }) {
  const [error, setError] = useState(first), [busy, setBusy] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError(undefined);
    api("login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: new FormData(e.currentTarget).get("password") }) })
      .then(onDone, (x: ApiError) => { setError(x.code); setBusy(false); });
  };
  return <main className="login"><form onSubmit={submit}><Brand /><h1>Sign in to your analytics</h1><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required autoFocus aria-describedby="problem" /><p id="problem" role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button></form></main>;
}

function Shell({ sites, onError, onSignOut }: { sites: Site[]; onError(code: string): void; onSignOut(): void }) {
  const [page, setPage] = useState(pageFromHash), [days, chooseDays] = useState(() => { const d = Number(recall("days")); return RANGES.some(([x]) => x === d) ? d : 30; }), [siteId, chooseSite] = useState(() => sites.find(s => s.id === recall("site"))?.id ?? sites[0]!.id), [dark, flip] = useDark();
  const setDays = (d: number) => { remember("days", String(d)); chooseDays(d); }, setSiteId = (id: string) => { remember("site", id); chooseSite(id); };
  const site = sites.find(s => s.id === siteId)!;
  useEffect(() => { const f = () => { setPage(pageFromHash()); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const { report, stale, error, retry } = useReport(siteId, days, onError);
  const never = useMemo(() => !SAMPLE && days === 90 && report && !report.totals.visits && !report.previous.visits, [report, days]);
  if (page === "realtime") return <Suspense fallback={<div className="loading">Loading the map</div>}><Realtime site={site.name} siteId={site.id} onBack={() => { location.hash = "overview"; }} onError={onError} /></Suspense>;
  const r = report ?? stale;
  return <div className="app">
    <header className="topbar"><Brand />
      <div className="site"><Globe2 />{sites.length > 1 ? <><select aria-label="Website" value={siteId} onChange={e => setSiteId(e.target.value)}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronsUpDown /></> : <span>{site.name}</span>}</div>
      <nav className="menu" aria-label="Reports">{(Object.keys(PAGES) as Page[]).map(p => { const Icon = ICONS[p]; return <a key={p} href={"#" + p} aria-current={p === page ? "page" : undefined}><Icon /><span className="long">{PAGES[p]}</span><span className="short">{SHORT[p]}</span></a>; })}</nav>
      <div className="tools-right">{SAMPLE && <span className="sample">Sample data</span>}<button className="icon" onClick={flip} aria-label={dark ? "Use light colours" : "Use dark colours"} title={dark ? "Light" : "Dark"}>{dark ? <Sun /> : <Moon />}</button>{!SAMPLE && <button className="icon" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut /></button>}</div>
    </header>
    <main className="main" aria-busy={!report}>
      <div className="title"><h1>{PAGES[page]}</h1><div className="seg" role="group" aria-label="Period">{RANGES.map(([d, l]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{l}</button>)}</div></div>
      {error && !report ? <div className="panel install"><h2>The report didn't load</h2><p>{problem(error)}</p><button className="primary" onClick={retry}>Try again</button></div>
        : !r ? <div className="loading">Loading your report</div>
        : <div className={report ? "" : "stale"}>{never || (!SAMPLE && !r.totals.visits && !r.previous.visits && page === "overview") ? <Install site={site} /> : <Body page={page} r={r} site={site} days={days} />}</div>}
    </main>
  </div>;
}

export default function App() {
  const [sites, setSites] = useState<Site[]>(), [gate, setGate] = useState<{ error?: string }>();
  const load = useCallback(() => { getSites().then(s => { setSites(s); setGate(undefined); }, (e: ApiError) => setGate({ error: e.code === "signed_out" ? undefined : e.code })); }, []);
  useEffect(load, [load]);
  const onError = useCallback((code: string) => { if (code === "signed_out") { setSites(undefined); setGate({}); } }, []);
  if (gate) return <Login first={gate.error} onDone={load} />;
  if (!sites) return <div className="loading">Loading</div>;
  return <Shell sites={sites} onError={onError} onSignOut={() => { void api("logout", { method: "POST" }).then(() => { setSites(undefined); setGate({}); }, () => {}); }} />;
}

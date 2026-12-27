import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Globe2, LogOut, Search, X } from "lucide-react";
import { api, ApiError, getSites, SAMPLE, useReport, useVisitors, type Report, type Site } from "./data";
import { categories, inCategory, matches } from "./pages";
import { countryName, Flag } from "./realtime/Flag";

const Realtime = lazy(() => import("./realtime/Realtime"));
const PAGES = { overview: "Overview", realtime: "Realtime", traffic: "Traffic", audience: "Audience", content: "Content", ai: "AI traffic" } as const;
type Page = keyof typeof PAGES;
const RANGES: [number, string][] = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "90 days"]];
const pageFromHash = (): Page => { const h = location.hash.slice(1); return Object.hasOwn(PAGES, h) ? h as Page : "overview"; };
const num = new Intl.NumberFormat("en"), short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const length = (s: number | null) => s === null ? "–" : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
const KINDS: Record<string, string> = { search: "Search", direct: "Direct", social: "Social", ai: "AI assistants", referral: "Other sites", campaign: "Campaign links" };

function Change({ now, before }: { now: number | null; before: number | null }) {
  if (!before || now === null) return <small className="flat">No earlier data</small>;
  const p = (now - before) / before * 100, up = p >= 0;
  return <small className={up ? "" : "down"}>{up ? <ArrowUpRight /> : <ArrowDownRight />}{up ? "+" : ""}{Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1)}%</small>;
}

function Trend({ report }: { report: Report }) {
  const [metric, setMetric] = useState<"visits" | "views">("visits"), [at, setAt] = useState<number>(), [w, setW] = useState(700);
  const box = useRef<HTMLDivElement>(null), H = 230, L = 44, B = 26, T = 10;
  useEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, []);
  const s = report.series, peak = Math.max(4, ...s.map(p => p[metric])), unit = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * unit).find(t => t * 4 >= peak && Number.isInteger(t)) ?? 10 * unit), max = tick * 4;
  const x = (i: number) => L + i / Math.max(1, s.length - 1) * (w - L - 8), y = (v: number) => T + (1 - v / max) * (H - T - B);
  const line = s.map((p, i) => `${x(i).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" ");
  const label = (t: number, long = false) => new Intl.DateTimeFormat("en-GB", report.step < 86_400_000 ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", ...(long && { weekday: "short" }) }).format(t);
  const every = Math.ceil(s.length / Math.max(2, Math.floor((w - L) / 78))), focus = at === undefined ? undefined : s[at];
  return <section className="block">
    <div className="head"><h2>{metric === "visits" ? "Visits" : "Page views"} over time</h2><div className="seg" role="group" aria-label="Show">{(["visits", "views"] as const).map(m => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>{m === "visits" ? "Visits" : "Page views"}</button>)}</div></div>
    <div className="trend" ref={box} onPointerLeave={() => setAt(undefined)} onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(s.length - 1, Math.max(0, Math.round((e.clientX - r.left - L) / (w - L - 8) * (s.length - 1))))); }}>
      <svg width={w} height={H} role="img" aria-label={`${metric === "visits" ? "Visits" : "Page views"}, highest ${num.format(Math.max(...s.map(p => p[metric])))}`}>
        <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4b4ded" stopOpacity=".2" /><stop offset="1" stopColor="#4b4ded" stopOpacity="0" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1={L} x2={w} y1={y(i * tick)} y2={y(i * tick)} className="grid" /><text x={L - 10} y={y(i * tick) + 4} textAnchor="end">{short.format(i * tick)}</text></g>)}
        {s.map((p, i) => (s.length - 1 - i) % every === 0 && x(i) > L + 14 && <text key={p.t} x={Math.min(x(i), w - 20)} y={H - 5} textAnchor="middle">{label(p.t)}</text>)}
        <polygon points={`${L},${y(0)} ${line} ${x(s.length - 1)},${y(0)}`} fill="url(#fill)" /><polyline points={line} className="line" />
        {focus && <><line x1={x(at!)} x2={x(at!)} y1={T} y2={H - B} className="cross" /><circle cx={x(at!)} cy={y(focus[metric])} r="5" className="spot" /></>}
      </svg>
      {focus && <div className="tip" style={{ left: Math.min(Math.max(x(at!), 80), w - 80) }}><b>{num.format(focus[metric])}</b> {metric === "visits" ? "visits" : "page views"}<span>{label(focus.t, true)}</span></div>}
    </div>
  </section>;
}

type Item = { key: string; label: ReactNode; n: number };
function Bars({ title, unit, items, total, empty, limit, note }: { title: string; unit: string; items: Item[]; total?: number; empty: string; limit?: number; note?: string }) {
  const [all, setAll] = useState(false); const max = Math.max(1, ...items.map(i => i.n)), shown = limit && !all ? items.slice(0, limit) : items;
  return <section className="block"><div className="head"><h2>{title}</h2>{items.length > 0 && <span className="unit">{unit}</span>}</div>
    {note && <p className="note">{note}</p>}
    {items.length === 0 ? <p className="empty">{empty}</p> : <ul className="bars">{shown.map(i => <li key={i.key}><i style={{ width: `${i.n / max * 100}%` }} /><span>{i.label}</span><b>{num.format(i.n)}</b>{total !== undefined && <small>{total ? (i.n / total * 100).toFixed(i.n / total < 0.0995 ? 1 : 0) : 0}%</small>}</li>)}</ul>}
    {limit && items.length > limit && <button className="more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
  </section>;
}
/** Every page on its own line; the search and the categories only narrow the list and add it up. */
function Pages({ r }: { r: Report }) {
  const [query, setQuery] = useState(""), [chosen, setChosen] = useState<string>();
  const groups = useMemo(() => categories(r.pages), [r]), category = groups.some(g => g.key === chosen) ? chosen : undefined;
  const shown = r.pages.filter(p => inCategory(p.name, category) && matches(p.name, query)), views = shown.reduce((a, p) => a + p.n, 0);
  const narrowed = category !== undefined || query.trim() !== "";
  return <>
    <label className="search"><Search /><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search pages" aria-label="Search pages" />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X /></button>}</label>
    {groups.length > 0 && <div className="cats" role="group" aria-label="Category"><button aria-pressed={!category} onClick={() => setChosen(undefined)}>All</button>{groups.map(g => <button key={g.key} aria-pressed={category === g.key} onClick={() => setChosen(category === g.key ? undefined : g.key)}>{g.label} <b>{short.format(g.n)}</b></button>)}</div>}
    <p className="sum" role="status">{narrowed && shown.length > 0 && <><b>{num.format(views)}</b> {views === 1 ? "view" : "views"} on {num.format(shown.length)} {shown.length === 1 ? "page" : "pages"}, {r.totals.views ? (views / r.totals.views * 100).toFixed(1) : 0}% of all views</>}</p>
    <Bars key={category + query} title="Pages" unit="Views" items={plain(shown)} total={r.totals.views} limit={15} empty={narrowed ? "No page matches. Try a shorter word or choose All." : "No page views in this period."} />
  </>;
}
const plain = (list: { name: string; n: number }[]): Item[] => list.map(x => ({ key: x.name, label: x.name, n: x.n }));
const places = (r: Report): Item[] => r.countries.map(c => ({ key: c.name, label: <><Flag cc={c.name} />{countryName(c.name)}</>, n: c.n }));
const kinds = (r: Report): Item[] => { const m = new Map<string, number>(); for (const s of r.sources) m.set(s.kind ?? "direct", (m.get(s.kind ?? "direct") ?? 0) + s.n); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: KINDS[k] ?? k, n })); };

function Now({ site }: { site: string }) {
  const list = useVisitors(site, useCallback(() => {}, [])) ?? [], cities = [...new Set(list.map(v => v.city ?? (v.cc ? countryName(v.cc) : "")).filter(Boolean))];
  return <a className="now" href="#realtime"><i className="dot" /><strong>{list.length}</strong><span>{list.length === 1 ? "person" : "people"} on the site in the last 10 minutes{cities.length > 0 && <em>{cities.slice(0, 4).join(", ")}{cities.length > 4 && ` and ${cities.length - 4} more places`}</em>}</span><b>Open live map</b></a>;
}

function Body({ page, r, site }: { page: Exclude<Page, "realtime">; r: Report; site: Site }) {
  const t = r.totals, ai = r.sources.filter(s => s.kind === "ai"), fromAi = ai.reduce((a, s) => a + s.n, 0);
  const perVisit = t.visits ? t.views / t.visits : null, before = r.previous.visits ? r.previous.views / r.previous.visits : null;
  if (page === "overview") return <>
    <section className="kpis">
      <article><span>Visits</span><strong>{num.format(t.visits)}</strong><Change now={t.visits} before={r.previous.visits} /></article>
      <article><span>Page views</span><strong>{num.format(t.views)}</strong><Change now={t.views} before={r.previous.views} /></article>
      <article><span>Pages per visit</span><strong>{perVisit === null ? "–" : perVisit.toFixed(1)}</strong><Change now={perVisit} before={before} /></article>
      <article title="From the first to the last page opened. Visits with one page are left out."><span>Time on site</span><strong>{length(t.seconds)}</strong><Change now={t.seconds} before={r.previous.seconds} /></article>
      <article><span>From AI assistants</span><strong>{num.format(fromAi)}</strong><small className="flat">{t.visits ? (fromAi / t.visits * 100).toFixed(1) : 0}% of visits</small></article>
    </section>
    <Now site={site.id} />
    <Trend report={r} />
    {r.sites.length > 1 && <Bars title="Websites" unit="Visits" items={plain(r.sites)} total={t.visits} empty="" />}
    <div className="cols"><Bars title="Top sources" unit="Visits" items={plain(r.sources).slice(0, 6)} total={t.visits} empty="No visits in this period." /><Bars title="Top pages" unit="Views" items={plain(r.pages).slice(0, 6)} empty="No page views in this period." /><Bars title="Countries" unit="Visits" items={places(r).slice(0, 6)} total={t.visits} empty="No locations in this period." /></div>
  </>;
  if (page === "traffic") return <><Trend report={r} /><div className="cols two"><Bars title="Kinds of source" unit="Visits" items={kinds(r)} total={t.visits} empty="No visits in this period." /><Bars title="Campaigns" unit="Visits" items={plain(r.campaigns)} limit={8} empty="Add utm_campaign to a link you share, and its visits are counted here." /></div><Bars title="All sources" unit="Visits" items={plain(r.sources)} total={t.visits} limit={15} empty="No visits in this period." /></>;
  if (page === "audience") return <><Bars title="Countries" unit="Visits" items={places(r)} total={t.visits} limit={12} empty="No locations in this period." /><div className="cols two"><Bars title="Devices" unit="Visits" items={r.devices.map(d => ({ key: d.name, label: d.name[0]!.toUpperCase() + d.name.slice(1), n: d.n }))} total={t.visits} empty="No devices in this period." /><Bars title="Browsers" unit="Visits" items={plain(r.browsers)} total={t.visits} empty="No browsers in this period." /></div><p className="foot">Kliqbaits doesn't store IP addresses. City is kept for 24 hours for the live map, then deleted; only the country stays.</p></>;
  if (page === "content") return <><Pages r={r} /><div className="cols two"><Bars title="First page of the visit" unit="Visits" items={plain(r.entries)} total={t.visits} limit={8} empty="No visits in this period." /><Bars title="Events" unit="Times" items={plain(r.events)} limit={8} empty="Call klixbait.track(&quot;signup&quot;) on your site to count an action here." /></div></>;
  return <><section className="lead"><strong>{num.format(fromAi)}</strong><p>visits came from AI assistants, {t.visits ? (fromAi / t.visits * 100).toFixed(1) : 0}% of all visits in this period.</p></section><Bars title="Assistants" unit="Visits" items={plain(ai)} total={fromAi} empty="No one has arrived from an AI assistant in this period." /><p className="foot">This counts people who clicked a link in an assistant's answer. Being quoted without a click can't be seen from your site.</p></>;
}

function Install({ site }: { site: Site }) {
  const code = `<script defer src="${location.origin}/k.js" data-site="${site.id}"></script>`; const [copied, setCopied] = useState(false);
  return <section className="install"><h2>No visits yet for {site.name}</h2><p>Add this line inside the head of every page. Visits show up here within a few seconds.</p><pre>{code}</pre><button className="primary" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button></section>;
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
  const [page, setPage] = useState(pageFromHash), [days, setDays] = useState(30), [siteId, setSiteId] = useState(sites[0]!.id);
  const site = sites.find(s => s.id === siteId)!;
  useEffect(() => { const f = () => { setPage(pageFromHash()); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  useEffect(() => { const el = document.querySelector<HTMLElement>(".tabs-main [aria-current]"), bar = el?.parentElement; if (el && bar) bar.scrollLeft = el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2; }, [page]);
  const { report, stale, error, retry } = useReport(siteId, days, onError);
  const never = useMemo(() => !SAMPLE && days === 90 && report && !report.totals.visits && !report.previous.visits, [report, days]);
  if (page === "realtime") return <Suspense fallback={<div className="loading">Loading the map</div>}><Realtime site={site.name} siteId={site.id} onBack={() => { location.hash = "overview"; }} onError={onError} /></Suspense>;
  const r = report ?? stale;
  return <div className="app">
    <header className="topbar"><Brand />
      <div className="site"><Globe2 />{sites.length > 1 ? <select aria-label="Website" value={siteId} onChange={e => setSiteId(e.target.value)}>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select> : <span>{site.name}</span>}</div>
      {SAMPLE ? <span className="sample">Sample data</span> : <button className="out" onClick={onSignOut}><LogOut /><span>Sign out</span></button>}
    </header>
    <nav className="tabs-main" aria-label="Reports">{(Object.keys(PAGES) as Page[]).map(p => <a key={p} href={"#" + p} aria-current={p === page ? "page" : undefined}>{PAGES[p]}</a>)}</nav>
    <main className="main" aria-busy={!report}>
      <div className="title"><h1>{PAGES[page]}</h1><div className="seg" role="group" aria-label="Period">{RANGES.map(([d, l]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{l}</button>)}</div></div>
      {error && !report ? <div className="install"><h2>The report didn't load</h2><p>{problem(error)}</p><button className="primary" onClick={retry}>Try again</button></div>
        : !r ? <div className="loading">Loading your report</div>
        : <div className={report ? "" : "stale"}>{never || (!SAMPLE && !r.totals.visits && !r.previous.visits && page === "overview") ? <Install site={site} /> : <Body page={page} r={r} site={site} />}</div>}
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

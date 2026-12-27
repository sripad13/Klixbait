import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Globe as GlobeIcon, Link2, LocateFixed, Map as MapIcon, Maximize, Minimize, Minus, Monitor, Moon, PanelRight, Plus, RotateCw, Search, Smartphone, Sparkles, Sun, Users, Volume2, VolumeX, X, ExternalLink } from "lucide-react";
import { Avatar } from "./Avatar";
import { countryName, Flag } from "./Flag";
import { useDark } from "../prefs";
import { SAMPLE, useVisitors, type LiveVisitor } from "../data";
import { Globe, MAX_ZOOM, MIN_ZOOM, type GlobeHandle, type Visitor as Pinned } from "./Globe";
import "./realtime.css";

const TABS = ["Visitors", "Pages", "Activity", "Clocks"] as const;
type Visitor = LiveVisitor & { place: string };
const lastSeen = (v: LiveVisitor) => v.trail[v.trail.length - 1]!.at;
type Tab = (typeof TABS)[number];
const KIND = { ai: Sparkles, search: Search, social: Users, referral: ExternalLink, direct: Link2, campaign: Link2 };
const ago = (ms: number) => ms < 45_000 ? "Just now" : `${Math.max(1, Math.round(ms / 60_000))}m ago`;
const clock = (tz: string, now: number) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(now);
const pageOf = (v: Visitor) => v.trail[v.trail.length - 1]!.path;
const span = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
function countBy<T>(list: T[], key: (t: T) => string): [string, number][] {
  const m = new Map<string, number>(); for (const t of list) m.set(key(t), (m.get(key(t)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
let audio: AudioContext | undefined;
function chime() {
  audio ??= new AudioContext(); void audio.resume();
  [660, 990].forEach((hz, i) => {
    const o = audio!.createOscillator(), g = audio!.createGain(), t = audio!.currentTime + i * 0.09;
    o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(audio!.destination); o.start(t); o.stop(t + 0.4);
  });
}

export default function Realtime({ site, siteId, onBack, onError }: { site: string; siteId: string; onBack(): void; onError(code: string): void }) {
  const root = useRef<HTMLDivElement>(null), globe = useRef<GlobeHandle>(null), sound = useRef(false);
  const [soundOn, setSoundOn] = useState(false), [panel, setPanel] = useState(true), [full, setFull] = useState(false);
  const [tab, setTab] = useState<Tab>("Visitors"), [query, setQuery] = useState(""), [country, setCountry] = useState<string>();
  const [flat, setFlat] = useState(false), [daylight, setDaylight] = useState(false), [zoom, setZoom] = useState(1);
  const [spin, setSpin] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [selectedId, setSelectedId] = useState<string>(), [now, setNow] = useState(Date.now);
  const [dark] = useDark();
  const loaded = useVisitors(siteId, useCallback(() => { if (sound.current) chime(); }, []), onError);
  const visitors: Visitor[] = useMemo(() => (loaded ?? []).map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })), [loaded]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") setSelectedId(undefined); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);

  const selected = visitors.find(v => v.id === selectedId);
  const countries = useMemo(() => countBy(visitors.filter(v => v.cc), v => v.cc!), [visitors]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visitors.filter(v => (!country || v.cc === country) && (!q || [v.place, countryName(v.cc), v.source, pageOf(v)].some(s => s.toLowerCase().includes(q))));
  }, [visitors, query, country]);
  const pinned = useMemo(() => shown.filter((v): v is Pinned => v.lat !== null && v.lng !== null), [shown]);
  const pages = useMemo(() => countBy(shown, pageOf), [shown]);
  const activity = useMemo(() => shown.flatMap(v => v.trail.map((t, i) => ({ v, ...t, first: i === 0 }))).sort((a, b) => b.at - a.at).slice(0, 60), [shown]);
  const clocks = useMemo(() => countBy(shown.filter(v => v.tz), v => v.place + "|" + (v.cc ?? "") + "|" + v.tz), [shown]);

  const select = useCallback((v: Visitor) => { setSelectedId(v.id); setSpin(false); if (v.lat !== null && v.lng !== null) globe.current?.flyTo({ lng: v.lng, lat: v.lat, zoom: 2 }); }, []);
  const chooseCountry = (cc: string) => {
    if (country === cc) { setCountry(undefined); return; }
    setCountry(cc); setSpin(false); setSelectedId(undefined);
    const there = visitors.filter((v): v is Pinned => v.cc === cc && v.lat !== null && v.lng !== null); if (!there.length) return;
    globe.current?.flyTo({ lng: there.reduce((s, v) => s + v.lng, 0) / there.length, lat: there.reduce((s, v) => s + v.lat, 0) / there.length, zoom: 2 });
  };
  const top = countries[0]?.[1] ?? 1;
  const canFull = document.fullscreenEnabled;

  return <div className={"rt" + (panel ? "" : " wide")} ref={root}>
    <header className="rt-top">
      <button className="ib line" onClick={onBack} aria-label="Back to overview"><ArrowLeft /></button>
      <h1>Realtime</h1><span className="rt-site">{site}</span>{SAMPLE && <span className="sample">Sample data</span>}
      <div className="rt-tools">
        <button className="ib line" aria-pressed={soundOn} aria-label="Sound when someone arrives" title="Sound when someone arrives" onClick={() => { sound.current = !soundOn; setSoundOn(!soundOn); if (!soundOn) chime(); }}>{soundOn ? <Volume2 /> : <VolumeX />}</button>
        <button className="ib line" aria-pressed={panel} aria-label="Show visitor panel" title="Show visitor panel" onClick={() => setPanel(!panel)}><PanelRight /></button>
        {canFull && <button className="ib line" aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"} onClick={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())}>{full ? <Minimize /> : <Maximize />}</button>}
      </div>
    </header>

    <section className="rt-main">
      <div className="rt-kpis">
        <div><span><i className="dot" />Online now</span><strong className="hot">{visitors.length}</strong></div>
        <div><span>Countries</span><strong>{countries.length}</strong></div>
        <div><span>Active pages</span><strong>{new Set(visitors.map(pageOf)).size}</strong></div>
        <p>Last 10 minutes</p>
      </div>
      <div className="stage">
        <Globe ref={globe} visitors={pinned} selected={selectedId} flat={flat} daylight={daylight} dark={dark} spin={spin} now={now} lift={selected && innerWidth <= 820 ? 95 : 0} onSelect={select} onPlace={city => { setQuery(city); setTab("Visitors"); setPanel(true); }} onZoom={setZoom} onTouch={() => setSpin(false)} />
        <div className="ctl ctl-top">
          <button className="ib" aria-label={flat ? "Show globe" : "Show flat map"} title={flat ? "Show globe" : "Show flat map"} onClick={() => setFlat(!flat)}>{flat ? <GlobeIcon /> : <MapIcon />}</button>
          <button className="ib" aria-pressed={daylight} aria-label="Show day and night" title="Show day and night" onClick={() => setDaylight(!daylight)}>{daylight ? <Sun /> : <Moon />}</button>
          <button className="ib" aria-pressed={spin} aria-label="Rotate slowly" title="Rotate slowly" onClick={() => setSpin(!spin)}><RotateCw /></button>
        </div>
        <div className="ctl ctl-zoom">
          <button className="ib" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM - 0.01} onClick={() => globe.current?.zoomBy(1.6)}><Plus /></button>
          <span>{zoom < 9.95 && zoom % 1 > 0.05 && zoom % 1 < 0.95 ? zoom.toFixed(1) : Math.round(zoom)}×</span>
          <button className="ib" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM + 0.01} onClick={() => globe.current?.zoomBy(1 / 1.6)}><Minus /></button>
          <button className="ib" aria-label="Reset view" title="Reset view" onClick={() => { globe.current?.reset(); setSelectedId(undefined); }}><LocateFixed /></button>
        </div>
        {selected && <aside className="card" aria-label={`Visitor in ${selected.place}`}>
          <div className="card-head"><span className="face-wrap"><Avatar id={selected.id} /><Flag cc={selected.cc} /></span><div><strong>{selected.place}</strong><span>{selected.city ? countryName(selected.cc) : "City unknown"}{selected.tz && `, ${clock(selected.tz, now)} there`}</span></div><button className="ib" aria-label="Close" onClick={() => setSelectedId(undefined)}><X /></button></div>
          <dl><div><dt>Came from</dt><dd>{selected.source}</dd></div><div><dt>Device</dt><dd>{selected.device[0]!.toUpperCase() + selected.device.slice(1)}</dd></div><div><dt>On site</dt><dd>{span(now - selected.trail[0]!.at)}</dd></div></dl>
          <ol>{selected.trail.slice(-4).reverse().map((t, i) => <li key={t.at + t.path} className={i ? "" : "cur"}><span>{t.path}</span><time>{ago(now - t.at)}</time></li>)}</ol>
        </aside>}
      </div>
      <div className="chips" role="group" aria-label="Filter by country">{countries.map(([cc, n]) => <button key={cc} aria-pressed={country === cc} onClick={() => chooseCountry(cc)}><Flag cc={cc} /><span>{countryName(cc)}</span><b>{n}</b><i style={{ width: `${Math.max(12, n / top * 100)}%` }} /></button>)}</div>
    </section>

    {panel && <aside className="rt-panel">
      <div className="tabs" role="tablist">{TABS.map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
      <label className="find"><Search /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by place, page or source" aria-label="Search by place, page or source" />{query && <button className="ib" aria-label="Clear search" onClick={() => setQuery("")}><X /></button>}</label>
      {country && <button className="only" onClick={() => setCountry(undefined)}><Flag cc={country} />Only {countryName(country)}<X /></button>}
      <div className="list" role="tabpanel" aria-label={tab}>
        {shown.length === 0 && <p className="none">{!loaded ? "Loading visitors" : visitors.length ? "No one matches right now. Clear the search or country to see everyone." : "No one has been on the site in the last 10 minutes. New visitors appear here within a few seconds."}</p>}
        {tab === "Visitors" && shown.map(v => { const Kind = KIND[v.kind as keyof typeof KIND] ?? Link2, Device = v.device !== "desktop" ? Smartphone : Monitor; return <button key={v.id} className="row" aria-current={v.id === selectedId} onClick={() => select(v)}>
          <span className="face-wrap"><Avatar id={v.id} /><Flag cc={v.cc} /></span>
          <span className="who"><span><strong>{v.place}</strong> {v.source}</span><small>{pageOf(v)}</small></span>
          <span className="meta"><span><Kind /><Device /></span><small>{ago(now - lastSeen(v))}</small></span><ChevronRight className="go" />
        </button>; })}
        {tab === "Pages" && pages.map(([p, n]) => <button key={p} className="row page" onClick={() => { setQuery(p); setTab("Visitors"); }}><i style={{ width: `${n / pages[0]![1] * 100}%` }} /><span>{p}</span><b>{n}</b></button>)}
        {tab === "Activity" && activity.map(a => <button key={a.v.id + a.at + a.path} className="row" onClick={() => select(a.v)}>
          <span className="face-wrap"><Avatar id={a.v.id} /><Flag cc={a.v.cc} /></span>
          <span className="who"><span><strong>{a.v.place}</strong> {a.first ? `arrived from ${a.v.source}` : "opened a page"}</span><small>{a.path}</small></span><span className="meta"><small>{ago(now - a.at)}</small></span>
        </button>)}
        {tab === "Clocks" && clocks.map(([k, n]) => { const [city, cc, tz] = k.split("|") as [string, string, string]; const time = clock(tz, now), h = Number(time.slice(0, 2)), Icon = h >= 6 && h < 18 ? Sun : Moon; return <div key={k} className="row"><Flag cc={cc} /><span className="who"><strong>{city}</strong><small>{n === 1 ? "1 visitor" : `${n} visitors`}</small></span><Icon className="sky" /><time className="big">{time}</time></div>; })}
      </div>
    </aside>}
  </div>;
}

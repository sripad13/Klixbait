import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink, Link2 } from "lucide-react";
import { PageName } from "./PageName";
import { pageLabel } from "./pages";
import { query, SAMPLE, useApi, type PageDetail } from "./data";
import { Choice, Empty, Figures, length, num, pageLink, Ranked, Section, share, Waiting, type Item } from "./ui";
import { type Period } from "./Period";

type Mode = "scroll" | "taps" | "stuck";
const spots = (seen: PageDetail["phone"], mode: Mode) => mode === "stuck" ? [...seen.rage, ...seen.dead] : seen.taps;
/** The page itself, drawn small, with the heatmap on top. The tracker on that page does the drawing. */
function Heatmap({ page, seen, small, mode }: { page: PageDetail; seen: PageDetail["phone"]; small: boolean; mode: Mode }) {
  const frame = useRef<HTMLIFrameElement>(null), box = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), [state, setState] = useState<"loading" | "ready" | "failed">("loading"), [width, setWidth] = useState(0);
  const w = small ? 390 : 1280, h = small ? 760 : 860, scale = Math.min(1, width / w);
  useEffect(() => { const el = box.current!, ro = new ResizeObserver(() => setWidth(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, []);
  const send = () => frame.current?.contentWindow?.postMessage({ kb: "map", mode: mode === "scroll" ? "scroll" : "taps", taps: spots(seen, mode), reach: seen.reach }, new URL(page.url).origin);
  useEffect(() => {
    if (!open) return; setState("loading");
    const hear = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && e.origin === new URL(page.url).origin && e.data?.kb === "ready") setState(e.data.path === new URL(page.url).pathname ? "ready" : "failed"); };
    addEventListener("message", hear); const t = setTimeout(() => setState(s => s === "ready" ? s : "failed"), 15_000);
    return () => { removeEventListener("message", hear); clearTimeout(t); };
  }, [open, page.url, small]);
  useEffect(() => { if (state === "ready") send(); }, [state, mode, seen]);
  return <div className={"heat" + (small ? " phone" : "")} ref={box} style={{ height: width ? h * scale : undefined }}>
    {open ? <><iframe key={String(small)} ref={frame} name="kb-map" title={`Heatmap of ${page.name}`} src={page.url + "#kb-map"} style={{ width: w, height: h, transform: `scale(${scale})` }} />
      {state !== "ready" && <p className="heat-note">{state === "loading" ? "Opening the page" : "The page opened, but the heatmap couldn't be drawn on it. It needs the current Kliqbaits line on the page, so clear the site's cache and try again."}</p>}</>
      : <div className="heat-note"><p>{SAMPLE ? "In your dashboard, the page opens here with its heatmap on top." : `The page opens here with ${mode === "scroll" ? "reading depth" : `${num.format(spots(seen, mode).length)} ${mode === "stuck" ? "taps that went wrong" : "taps"}`} drawn on top.`}</p>{!SAMPLE && <button className="primary" onClick={() => setOpen(true)}>Show the heatmap</button>}</div>}
  </div>;
}
/** The page from top to bottom: each line is as wide as the share of readers who saw it. */
function Depth({ reach }: { reach: number[] }) {
  const half = reach.findIndex(v => v < 50), lines = 41;
  return <div className="depth"><h3>How far people read</h3><div className="depth-body"><svg viewBox={`0 0 200 ${lines * 10}`} preserveAspectRatio="none" role="img" aria-label={`${Math.round(reach[25]!)}% reach a quarter of the page, ${Math.round(reach[50]!)}% the middle, ${Math.round(reach[100]!)}% the end`}>
    {Array.from({ length: lines }, (_, i) => { const v = reach[Math.round(i / (lines - 1) * 100)]!; return <g key={i}><rect x="0" y={i * 10 + 3} width="200" height="3" className="track" /><rect x="0" y={i * 10 + 3} width={v * 2} height="3" className={half >= 0 && i / (lines - 1) * 100 >= half ? "late" : ""} /></g>; })}</svg>
    <ul>{[[25, "a quarter"], [50, "halfway"], [75, "three quarters"], [100, "the end"]].map(([p, t]) => <li key={p} style={{ top: `${p}%` }}><b>{Math.round(reach[p as number]!)}%</b>{t}</li>)}</ul></div>
    <p>{half < 0 ? "More than half of your readers reach the end." : `Half of your readers have left by ${half}% of the page.`}</p></div>;
}

const step = (x: { name: string | null; n: number }, none: string): Item => ({ key: x.name ?? "", label: x.name ? <PageName name={x.name} /> : <span className="quiet">{none}</span>, n: x.n, href: x.name ? pageLink(x.name) : undefined });
export default function PageView({ site, period, name, onError, pick }: { site: string; period: Period; name: string; onError(code: string): void; pick: ReactNode }) {
  const { data: p, error, reload } = useApi<PageDetail>("page?" + query(site, period, "&name=" + encodeURIComponent(name)), onError);
  const [device, setDevice] = useState<"phone" | "wide">(), [mode, setMode] = useState<Mode>("scroll");
  const back = <div className="title"><a className="back" href="#pages"><ArrowLeft />All pages</a>{pick}</div>;
  if (!p) return <>{back}<h1 className="page-name">{name}</h1><Waiting error={error} retry={reload} what="this page" /></>;
  const which = device ?? (p.phone.n >= p.wide.n ? "phone" : "wide"), seen = p[which], n = p.phone.n + p.wide.n, most = n ? (p.phone.reach[75]! * p.phone.n + p.wide.reach[75]! * p.wide.n) / n : null;
  const seconds = n ? ((p.phone.seconds ?? 0) * p.phone.n + (p.wide.seconds ?? 0) * p.wide.n) / n : null, left = p.after.find(a => a.name === null)?.n ?? 0, steps = p.after.reduce((a, x) => a + x.n, 0);
  return <>{back}
    <h1 className="page-name">{pageLabel(p.name, p.title)}</h1><a className="page-url" href={p.url} target="_blank" rel="noreferrer">{p.url.replace("https://", "")}<ExternalLink /></a><a className="more make" href={"#posts=" + encodeURIComponent(name)}><Link2 />Make a link for a post</a>
    <Figures items={[["Views", num.format(p.views)], ["Visits", num.format(p.visits)], ["Avg time on the page", length(seconds)], ["Read most of it", most === null ? "–" : `${Math.round(most)}%`]]} />
    <Section title="Heatmap" note={`From ${num.format(seen.n)} ${seen.n === 1 ? "view" : "views"} on ${which === "phone" ? "phones" : "laptops and tablets"}.${seen.n < 30 ? " With so few, treat it as a first hint." : ""}`}
      aside={<div className="picks"><Choice label="What to show" value={mode} onChange={setMode} options={[["scroll", "Scroll"], ["taps", "Taps"], ["stuck", "Wrong taps"]]} /><Choice label="Device" value={which} onChange={setDevice} options={[["phone", "Phones"], ["wide", "Laptops"]]} /></div>}>
      {mode === "stuck" && seen.n > 0 && <p className="lede">{seen.rage.length + seen.dead.length ? <><b>{num.format(seen.rage.length)}</b> quick repeated taps and <b>{num.format(seen.dead.length)}</b> taps that did nothing.</> : "No repeated taps, and no taps that did nothing."}</p>}
      {seen.n === 0 ? <Empty>Nothing yet for {which === "phone" ? "phones" : "laptops"}. The map fills up as people read this page.</Empty>
        : <div className={"heat-row" + (which === "phone" ? " phone" : "")}><Heatmap page={p} seen={seen} small={which === "phone"} mode={mode} /><Depth reach={seen.reach} /></div>}
    </Section>
    <div className="cols"><Ranked title="Before this page" unit="Times" items={p.before.map(x => step(x, "Started the visit here"))} empty="Nothing recorded." /><Ranked title="After this page" unit="Times" items={p.after.map(x => step(x, "Left this site"))} empty="Nothing recorded." />
      <Ranked title="Links to other addresses" unit="Times" items={p.out.map(x => ({ key: x.name, label: <span>{x.name}</span>, n: x.n, href: x.name.includes("/") ? pageLink(x.name) : undefined }))} empty="No one has followed a link to another address, such as your games, from here." /></div>
    {steps > 0 && <p className="foot">{share(left, steps)} of the time, this is the last page of the visit.{p.latest !== undefined && ` The pages before and after come from the site's latest ${num.format(p.latest)} page views.`}</p>}
  </>;
}

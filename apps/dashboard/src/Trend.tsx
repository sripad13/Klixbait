import { useEffect, useRef, useState } from "react";
import type { Report } from "./data";
export type Metric = "visits" | "views";
const num = new Intl.NumberFormat("en"), short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const NAME = { visits: "visits", views: "page views" };

/** Days before the first recorded visit say nothing, so a new site starts at (at least) its last seven days. */
export function shownSeries(r: Report) {
  const first = r.series.findIndex(p => p.views || p.visits);
  const cut = r.step < 86_400_000 || r.previous.visits || first < 1 ? 0 : Math.min(first, Math.max(0, r.series.length - 7));
  return { series: r.series.slice(cut), began: cut ? r.series[first]!.t : undefined };
}

export function Trend({ report, metric }: { report: Report; metric: Metric }) {
  const [at, setAt] = useState<number>(), [{ w, H }, setSize] = useState({ w: 700, H: 250 }), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, H: Math.max(220, el.clientHeight) })); ro.observe(el); return () => ro.disconnect(); }, []);
  const s = shownSeries(report).series, L = 38, B = 28, T = 12, hourly = report.step < 86_400_000;
  const peak = Math.max(4, ...s.map(p => p[metric])), unit = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * unit).find(t => t * 4 >= peak && Number.isInteger(t)) ?? 10 * unit), max = tick * 4;
  const band = (w - L) / s.length, bar = Math.min(46, Math.max(2, band * 0.68)), x = (i: number) => L + band * (i + 0.5), y = (v: number) => T + (1 - v / max) * (H - T - B);
  const label = (t: number, long = false) => new Intl.DateTimeFormat("en-GB", hourly ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", ...(long && { weekday: "short" }) }).format(t);
  const every = Math.ceil(s.length / Math.max(2, Math.floor((w - L) / 72))), focus = at === undefined ? undefined : s[at], last = s.length - 1;
  const point = (clientX: number, left: number) => setAt(Math.min(last, Math.max(0, Math.floor((clientX - left - L) / band))));
  return <div className="trend" ref={box} onPointerLeave={() => setAt(undefined)} onPointerDown={e => point(e.clientX, e.currentTarget.getBoundingClientRect().left)} onPointerMove={e => point(e.clientX, e.currentTarget.getBoundingClientRect().left)}>
    <svg width={w} height={H} role="img" aria-label={`${NAME[metric]} per ${hourly ? "hour" : "day"}, highest ${num.format(Math.max(...s.map(p => p[metric])))}`}>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1={L} x2={w} y1={y(i * tick)} y2={y(i * tick)} className="grid" /><text x={L - 9} y={y(i * tick) + 4} textAnchor="end">{short.format(i * tick)}</text></g>)}
      {s.map((p, i) => (last - i) % every === 0 && x(i) > L + 12 && <text key={p.t} x={Math.min(x(i), w - 20)} y={H - 6} textAnchor="middle">{label(p.t)}</text>)}
      {s.map((p, i) => { const v = p[metric], h = v ? Math.max(3, y(0) - y(v)) : 0, r = Math.min(5, bar / 2, h); return h > 0 && <path key={p.t} className={"col" + (i === at ? " on" : "") + (i === last ? " now" : "")} d={`M${x(i) - bar / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />; })}
    </svg>
    {focus && <div className="tip" style={{ left: Math.min(Math.max(x(at!), 78), w - 78) }}><b>{num.format(focus[metric])}</b> {focus[metric] === 1 ? NAME[metric].slice(0, -1) : NAME[metric]}<span>{label(focus.t, true)}{at === last && (hourly ? ", this hour so far" : ", so far today")}</span></div>}
  </div>;
}

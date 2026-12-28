import { useEffect, useRef, useState } from "react";
import type { Note, Report } from "./data";
export type Metric = "visits" | "views";
const num = new Intl.NumberFormat("en"), short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const NAME = { visits: "visits", views: "page views" };

/** Days before the first recorded visit say nothing, so a new site starts at (at least) its last seven days. */
export function shownSeries(r: Report) {
  const first = r.series.findIndex(p => p.views || p.visits);
  const cut = r.step < 86_400_000 || r.previous.visits || first < 1 ? 0 : Math.min(first, Math.max(0, r.series.length - 7));
  // A month's point sits in its middle, so it can't say on which day tracking began.
  return { series: r.series.slice(cut), began: cut && !r.imported && r.unit === "day" ? r.series[first]!.t : undefined };
}

/** Which column a note belongs to, or -1 when it is outside the chart. */
export const noteColumn = (day: string, r: Report, series: Report["series"]) => r.unit === "hour" ? -1 : series.findIndex(p => { const d = new Date(p.t - new Date(p.t).getTimezoneOffset() * 60_000).toISOString(); return r.unit === "month" ? d.slice(0, 7) === day.slice(0, 7) : d.slice(0, 10) === day; });
/** Is any of the shown chart imported? */
export const hasImported = (r: Report) => shownSeries(r).series.some(p => (p.visits || p.views) && isImported(p.t, r));
export const shownNotes = (notes: Note[], r: Report) => { const { series } = shownSeries(r); return notes.filter(n => noteColumn(n.day, r, series) >= 0).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0); };

/** Whether a column holds only imported days. A month counts once all of it does. */
const isImported = (t: number, r: Report) => { if (!r.imported || r.unit === "hour") return false; const d = new Date(t), end = r.unit === "month" ? new Date(d.getFullYear(), d.getMonth() + 1, 0, 12) : d; return new Date(end.getTime() - end.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) <= r.imported; };

export function Trend({ report, metric, notes = [] }: { report: Report; metric: Metric; notes?: Note[] }) {
  const [at, setAt] = useState<number>(), [{ w, H }, setSize] = useState({ w: 700, H: 250 }), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, H: Math.max(220, el.clientHeight) })); ro.observe(el); return () => ro.disconnect(); }, []);
  const s = shownSeries(report).series, L = 38, B = 28, T = notes.length ? 32 : 12, hourly = report.unit === "hour", monthly = report.unit === "month";
  const peak = Math.max(4, ...s.map(p => p[metric])), unit = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * unit).find(t => t * 4 >= peak && Number.isInteger(t)) ?? 10 * unit), max = tick * 4;
  const band = (w - L) / s.length, bar = Math.min(30, Math.max(2, band * 0.56)), x = (i: number) => L + band * (i + 0.5), y = (v: number) => T + (1 - v / max) * (H - T - B);
  const label = (t: number, long = false) => new Intl.DateTimeFormat("en-GB", hourly ? { hour: "2-digit", minute: "2-digit" } : monthly ? { month: long ? "long" : "short", ...(long && { year: "numeric" }) } : { day: "numeric", month: "short", ...(long && { weekday: "short" }) }).format(t);
  const every = Math.ceil(s.length / Math.max(2, Math.floor((w - L) / 72))), focus = at === undefined ? undefined : s[at], last = s.length - 1;
  const point = (clientX: number, left: number) => setAt(Math.min(last, Math.max(0, Math.floor((clientX - left - L) / band))));
  return <div className="trend" ref={box} onPointerLeave={() => setAt(undefined)} onPointerDown={e => point(e.clientX, e.currentTarget.getBoundingClientRect().left)} onPointerMove={e => point(e.clientX, e.currentTarget.getBoundingClientRect().left)}>
    <svg width={w} height={H} role="img" aria-label={`${NAME[metric]} per ${report.unit}, highest ${num.format(Math.max(...s.map(p => p[metric])))}`}>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1={L} x2={w} y1={y(i * tick)} y2={y(i * tick)} className="grid" /><text x={L - 9} y={y(i * tick) + 4} textAnchor="end">{short.format(i * tick)}</text></g>)}
      {s.map((p, i) => (last - i) % every === 0 && x(i) > L + 12 && <text key={p.t} x={Math.min(x(i), w - 24)} y={H - 6} textAnchor="middle">{label(p.t)}</text>)}
      {s.map((p, i) => { const v = p[metric], h = v ? Math.max(3, y(0) - y(v)) : 0, r = Math.min(3, bar / 2, h); return h > 0 && <path key={p.t} className={"col" + (i === at ? " on" : "") + (i === last && !report.over ? " now" : isImported(p.t, report) ? " ga" : "")} d={`M${x(i) - bar / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />; })}
      {[...new Set(notes.map(n => noteColumn(n.day, report, s)))].map(c => { const here = notes.flatMap((n, i) => noteColumn(n.day, report, s) === c ? [i + 1] : []), text = here.length > 1 ? `${here[0]}–${here[here.length - 1]}` : `${here[0]}`, r = here.length > 1 ? 15 : 10; return <g key={c} className="mark"><line x1={x(c)} x2={x(c)} y1={20} y2={y(0)} /><rect x={x(c) - r} y={0} width={2 * r} height={20} rx={10} /><text x={x(c)} y={14.5} textAnchor="middle">{text}</text></g>; })}
    </svg>
    {focus && <div className="tip" style={{ left: Math.min(Math.max(x(at!), 78), w - 78) }}><b>{num.format(focus[metric])}</b> {focus[metric] === 1 ? NAME[metric].slice(0, -1) : NAME[metric]}<span>{label(focus.t, true)}{at === last && !report.over && (hourly ? ", this hour so far" : monthly ? ", this month so far" : ", so far today")}{isImported(focus.t, report) && ", from Google Analytics"}</span>{notes.filter(n => noteColumn(n.day, report, s) === at).map(n => <em key={n.id}>{n.text}</em>)}</div>}
  </div>;
}

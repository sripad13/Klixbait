// Which days a report is about: the names, and the control that picks them.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
/** "today", "yesterday", "1" (24 hours), "7" … "365", or two dates as 2026-12-01..2026-12-07. */
export type Period = string;
const PRESETS: [Period, string, string, string][] = [
  ["today", "Today", "today", "yesterday by this time"], ["yesterday", "Yesterday", "yesterday", "the day before"], ["1", "Last 24 hours", "in the last 24 hours", "the 24 hours before"],
  ["7", "Last 7 days", "in the last 7 days", "the 7 days before"], ["30", "Last 30 days", "in the last 30 days", "the 30 days before"], ["90", "Last 90 days", "in the last 90 days", "the 90 days before"], ["365", "Last 12 months", "in the last 12 months", "the year before"],
];
const DAY = 86_400_000, local = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 10), dates = (p: Period) => p.split("..") as [string, string], isRange = (p: Period) => /^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/.test(p);
export const isPeriod = (p: string) => isRange(p) || PRESETS.some(([k]) => k === p);
export const daysIn = (p: Period) => isRange(p) ? Math.round((Date.parse(dates(p)[1]) - Date.parse(dates(p)[0])) / DAY) + 1 : Number(p) || 1;
/** Reading details are offered for about three months at a time. */
export const within = (p: Period): Period => daysIn(p) > 92 ? "90" : p;
/** Figures that still change by the minute. */
export const isLive = (p: Period) => p === "today" || p === "1";
const say = (d: string, year: boolean) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }) }).format(new Date(d + "T12:00:00"));
const rangeName = (p: Period) => { const [a, b] = dates(p), year = a.slice(0, 4) !== b.slice(0, 4) || b.slice(0, 4) !== String(new Date().getFullYear()); return a === b ? say(a, year) : `${say(a, year)} to ${say(b, year)}`; };
export const against = (p: Period) => isRange(p) ? daysIn(p) === 1 ? "the day before" : `the ${daysIn(p)} days before` : PRESETS.find(([k]) => k === p)![3];

/** `sentence`: the choices finish the headline "Visits …". `long`: also periods over three months. */
export function PeriodPick({ value, onChange, sentence, long = true }: { value: Period; onChange(p: Period): void; sentence?: boolean; long?: boolean }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), own = isRange(value), today = local(Date.now()), [a, b] = own ? dates(value) : [local(Date.now() - 6 * DAY), today];
  useEffect(() => {
    if (!open) return; const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", out); addEventListener("keydown", key); return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", key); };
  }, [open]);
  const [wrong, setWrong] = useState<string>();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), [from, to] = [String(f.get("from")), String(f.get("to"))].sort() as [string, string], p = `${from}..${to}`;
    if (!from || to > today) return setWrong("Pick two dates up to today."); if (!long && daysIn(p) > 92) return setWrong("This page shows up to 92 days at a time."); setWrong(undefined); setOpen(false); onChange(p);
  };
  return <div className="pick" ref={box}>
    <select aria-label="Period" value={value} onChange={e => { if (e.target.value === "dates") return setOpen(true); setOpen(false); onChange(e.target.value); }}>
      {PRESETS.filter(([k]) => long || k !== "365").map(([k, name, inside]) => <option key={k} value={k}>{sentence ? inside : name}</option>)}
      {own && <option value={value}>{sentence ? (daysIn(value) === 1 ? "on " : "from ") + rangeName(value) : rangeName(value)}</option>}<option value="dates">{own ? "Other dates…" : sentence ? "between two dates…" : "Choose dates…"}</option>
    </select><ChevronDown />
    {open && <form className="dates" onSubmit={submit}><label>From<input type="date" name="from" defaultValue={a} max={today} min={local(Date.now() - 790 * DAY)} required autoFocus /></label><label>To<input type="date" name="to" defaultValue={b} max={today} min={local(Date.now() - 790 * DAY)} required /></label><button className="primary">Show</button>{wrong && <p role="alert">{wrong}</p>}</form>}
  </div>;
}

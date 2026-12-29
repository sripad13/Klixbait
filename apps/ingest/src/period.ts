// What stretch of time a report is about.
import { addDays, dayOf, dayStart } from "./day.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Up to this many days a chart has a column per day; reading details are offered for as long. */
const MOST_DAYS = 92, HISTORY = 800;
export type Period = {
  /** the same for everyone who asks for the same stretch */ key: string; from: number; /** now, if it isn't over */ to: number; over: boolean;
  /** Hour by hour, on the viewer's clock: "rolling" for the last 24 hours, "day" for one calendar day. Otherwise whole days, the owner's. */ hourly?: "rolling" | "day";
  /** first and last calendar day, and how many */ first: string; last: string; days: number; /** minutes east of UTC that `first` and `last` go by */ clock: number; /** months, compared with the year before */ year: boolean;
};
export const byMonth = (p: { days: number }) => p.days > MOST_DAYS;
const isDay = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);

/** `text`: 1, 7, 30, 90, 365, today, yesterday, or two dates as 2026-12-01..2026-12-07. `long`: also more than about three months. */
export function readPeriod(text: string, offset: number, own: number, now: number, long: boolean): Period | undefined {
  if (!Number.isInteger(offset) || Math.abs(offset) > 840) return undefined;
  if (text === "1") { const shift = offset * 60_000, from = Math.floor((now + shift) / HOUR) * HOUR - shift - 23 * HOUR; return { key: `24h-${from}`, from, to: now, over: false, hourly: "rolling", first: dayOf(from, offset), last: dayOf(now, offset), days: 1, clock: offset, year: false }; }
  const here = dayOf(now, offset), named = text === "today" ? [here, here] : text === "yesterday" ? [addDays(here, -1), addDays(here, -1)] : text.split("..");
  if (named.length === 2) {
    const [first, last] = named as [string, string], one = first === last, clock = one ? offset : own, today = dayOf(now, clock); if (!isDay(first) || !isDay(last) || first > last || last > here || first < addDays(here, -HISTORY)) return undefined;
    const end = last > today ? today : last, days = Math.round((Date.parse(end) - Date.parse(first)) / DAY) + 1, over = end < today, from = dayStart(first, clock); if (days < 1 || (!long && days > MOST_DAYS)) return undefined;
    return { key: `${first}..${end}-${from}`, from, to: over ? dayStart(addDays(end, 1), clock) - 1 : now, over, ...(one && { hourly: "day" as const }), first, last: end, days, clock, year: false };
  }
  const days = Number(text), today = dayOf(now, own); if (![7, 30, 90].includes(days) && !(days === 365 && long)) return undefined;
  const [y, m] = today.split("-").map(Number) as [number, number], first = days === 365 ? new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10) : addDays(today, 1 - days);
  return { key: `${days}d-${today}`, from: dayStart(first, own), to: now, over: false, first, last: today, days, clock: own, year: days === 365 };
}

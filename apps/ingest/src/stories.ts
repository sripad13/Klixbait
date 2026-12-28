import { dayOf, dayStart } from "./day.ts";
import { liveFrom } from "./reading.ts";
import { HUMAN, PAGE, SITES } from "./report.ts";
import type { Story } from "./types.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR, HISTORY = 90 * DAY;
/** A "usual" from fewer stories than this would mostly be chance. */
export const MIN_STORIES = 5;
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

type Found = { site: string; path: string; origin: string; title: string | null; start: number; per: number[]; source: string | null; kind: string | null; most: number | null; seconds: number | null };
/**
 * Stories that got their first reader in a stretch of time. Pages give only a publish date, so a story's clock starts at that reader,
 * and only if it was within a day of the date. The day before the stretch is read too, to see whether someone was there already.
 */
async function find(db: D1Database, site: string, from: number, to: number, offset: number): Promise<Found[]> {
  const a = `a AS MATERIALIZED (SELECT path, max(origin) AS origin, max(born) AS pub, min(at) AS start, max(page_title) AS title FROM e GROUP BY 1 HAVING pub IS NOT NULL AND start >= ?2 AND abs(julianday(date((start + ?4) / 1000, 'unixepoch')) - julianday(pub)) <= 1 ORDER BY start DESC LIMIT 200)`;
  const base = `WITH e AS MATERIALIZED (SELECT path, origin, received_at AS at, page_title, source, source_kind, json_extract(properties, '$.published') AS born FROM events WHERE site_id = ?1 AND received_at >= ?2 - ${DAY} AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview'), ${a} `;
  const [views, read] = await db.batch<Record<string, unknown>>([
    `${base}SELECT path, a.origin, start, title, CAST((at - start) / ${HOUR} AS INTEGER) AS h, coalesce(source, 'Direct') AS source, coalesce(source_kind, 'direct') AS kind, count(*) AS n FROM e JOIN a USING (path) WHERE at < start + ${DAY} GROUP BY 1, 2, 3, 4, 5, 6, 7`,
    `${base}SELECT a.path, avg(scroll >= 75) AS most, avg(seconds) AS seconds FROM a JOIN leaves l ON l.site_id = ?1 AND l.path = a.path AND +l.at >= start AND +l.at < start + ${DAY} GROUP BY 1`,
  ].map(sql => db.prepare(sql).bind(site, from, to, offset * 60_000)));
  const out = new Map<string, Found & { from: Map<string, number> }>();
  for (const r of views!.results as { path: string; origin: string; start: number; title: string | null; h: number; source: string; kind: string; n: number }[]) {
    let s = out.get(r.path); if (!s) out.set(r.path, s = { site, path: r.path, origin: r.origin, title: r.title, start: r.start, per: Array(24).fill(0) as number[], source: null, kind: null, most: null, seconds: null, from: new Map() });
    s.per[r.h]! += r.n; const key = r.source + "\n" + r.kind, n = (s.from.get(key) ?? 0) + r.n; s.from.set(key, n);
  }
  for (const r of read!.results as { path: string; most: number; seconds: number }[]) Object.assign(out.get(r.path) ?? {}, { most: r.most, seconds: r.seconds });
  return [...out.values()].map(({ from: by, ...s }) => { const [source, kind] = [...by].sort((x, y) => y[1] - x[1])[0]![0].split("\n"); return { ...s, source: source!, kind: kind! }; });
}
/** Keeps the stories that started on `day`. Called once the day after is over, so all of them had their 24 hours. */
export async function storeStories(db: D1Database, site: string, day: string, offset: number): Promise<void> {
  const from = dayStart(day, offset), list = (await find(db, site, from, from + 2 * DAY - 1, offset)).filter(s => s.start < from + DAY); if (!list.length) return;
  await db.prepare("INSERT OR IGNORE INTO ga_stories (site_id, path, origin, title, start, hours, own, source, kind, most, seconds) SELECT ?1, value ->> 'path', value ->> 'origin', value ->> 'title', value ->> 'start', value ->> 'per', 1, value ->> 'source', value ->> 'kind', value ->> 'most', value ->> 'seconds' FROM json_each(?2)").bind(site, JSON.stringify(list)).run();
}

/** The first 24 hours of each story, against the median of the site's other stories at the same age. */
export async function stories(db: D1Database, sites: string[], from: number, now: number, offset: number, to = now): Promise<Story[]> {
  type Shown = { title: string | null; start: number; per: number[]; source: string | null; kind: string | null; most: number | null; seconds: number | null }; const found = new Map<string, Shown>();
  // Kept stories: our own, and from Google Analytics until there are enough of those.
  const kept = await db.prepare(`SELECT ${PAGE} AS name, title, start, hours, source, kind, most, seconds FROM ga_stories WHERE ${SITES} AND start >= ?2`).bind(JSON.stringify(sites), now - HISTORY).all<{ name: string; hours: string } & Omit<Shown, "per">>();
  for (const { name, hours, ...r } of kept.results) found.set(name, { ...r, per: JSON.parse(hours) as number[] });
  // The last finished day's own stories aren't kept yet: they may still have hours to go.
  const oldest = dayStart(dayOf(now - HISTORY, offset), offset);
  for (const [site, at] of await liveFrom(db, sites, oldest, offset)) for (const s of await find(db, site, Math.max(oldest, at - DAY), now, offset)) {
    const name = (site === sites[0] ? "" : s.origin.replace("https://", "")) + s.path, had = found.get(name); if (!had || had.start > s.start) found.set(name, s);
  }
  /** Views by the end of each hour; [0] is the start. */
  const curve = (per: number[]) => per.reduce((a, n) => [...a, a[a.length - 1]! + n], [0]);
  const all = [...found].map(([name, s]) => ({ name, ...s, sum: curve(s.per), done: now - s.start >= DAY })), past = all.filter(s => s.done);
  return all.filter(s => s.start <= to && (s.start >= from || (!s.done && to === now))).sort((a, b) => b.start - a.start).slice(0, 100).map(s => {
    const others = past.filter(o => o.name !== s.name), age = Math.min(24, (now - s.start) / HOUR), h = Math.min(23, Math.floor(age));
    const usual = others.length >= MIN_STORIES ? Array.from({ length: 25 }, (_, i) => median(others.map(o => o.sum[i]!))) : null;
    return {
      name: s.name, title: s.title, start: s.start, age, views: s.sum[24]!, usual: usual && usual[h]! + (usual[h + 1]! - usual[h]!) * (age - h),
      // The hour that is still running has no end point yet.
      curve: s.sum.slice(0, s.done ? 25 : h + 1), usualCurve: usual, source: s.source, kind: s.kind, most: s.most, seconds: s.seconds,
    };
  });
}

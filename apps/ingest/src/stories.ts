import { HUMAN, PAGE, SITES } from "./report.ts";
import type { Story } from "./types.ts";
const HOUR = 3_600_000, DAY = 24 * HOUR, HISTORY = 90 * DAY;
/** A "usual" from fewer stories than this would mostly be chance. */
export const MIN_STORIES = 5;
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/**
 * The first 24 hours of each story, against the median of the site's other stories at the same age.
 * Pages give only a publish date, so a story's clock starts at its first reader, and only if that was within a day of that date.
 */
export async function stories(db: D1Database, sites: string[], from: number, now: number, offset: number): Promise<Story[]> {
  const base = `WITH e AS (SELECT site_id, path, ${PAGE} AS name, received_at AS at, session_id, page_title, source, source_kind, json_extract(properties, '$.published') AS born FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} AND event_type = 'pageview'),
    a AS (SELECT site_id, path, max(born) AS pub, min(at) AS start, max(page_title) AS title FROM e GROUP BY 1, 2 HAVING pub IS NOT NULL AND abs(julianday(date((start + ?4) / 1000, 'unixepoch')) - julianday(pub)) <= 1 ORDER BY start DESC LIMIT 200) `;
  const [hours, sources, reading] = await db.batch<Record<string, unknown>>([
    `${base}SELECT name, start, title, CAST((at - start) / ${HOUR} AS INTEGER) AS h, count(*) AS n FROM e JOIN a USING (site_id, path) WHERE at < start + ${DAY} GROUP BY 1, 2, 3, 4`,
    `${base}SELECT name, coalesce(source, 'Direct') AS source, coalesce(source_kind, 'direct') AS kind, count(DISTINCT session_id) AS n FROM e JOIN a USING (site_id, path) WHERE at < start + ${DAY} GROUP BY 1, 2, 3 ORDER BY n DESC`,
    `${base}SELECT ${PAGE.replaceAll("path", "l.path").replaceAll("site_id", "l.site_id")} AS name, avg(scroll >= 75) AS most, avg(seconds) AS seconds FROM leaves l JOIN a ON a.site_id = l.site_id AND a.path = l.path WHERE l.at >= start AND l.at < start + ${DAY} GROUP BY 1`,
  ].map(sql => db.prepare(sql).bind(JSON.stringify(sites), now - HISTORY, now, offset * 60_000)));
  const found = new Map<string, { title: string | null; start: number; per: number[] }>();
  for (const r of hours!.results as { name: string; start: number; title: string | null; h: number; n: number }[]) {
    let s = found.get(r.name); if (!s) found.set(r.name, s = { title: r.title, start: r.start, per: Array(24).fill(0) as number[] }); s.per[r.h] = r.n;
  }
  // Older stories from Google Analytics fill in what is usual until there are enough of our own.
  const older = await db.prepare(`SELECT ${PAGE} AS name, title, start, hours FROM ga_stories WHERE ${SITES} AND start >= ?2`).bind(JSON.stringify(sites), now - HISTORY).all<{ name: string; title: string | null; start: number; hours: string }>();
  for (const r of older.results) { const mine = found.get(r.name); if (!mine || mine.start > r.start) found.set(r.name, { title: r.title ?? mine?.title ?? null, start: r.start, per: JSON.parse(r.hours) as number[] }); }
  /** Views by the end of each hour; [0] is the start. */
  const curve = (per: number[]) => per.reduce((a, n) => [...a, a[a.length - 1]! + n], [0]);
  const all = [...found].map(([name, s]) => ({ name, ...s, sum: curve(s.per), done: now - s.start >= DAY })), past = all.filter(s => s.done);
  const from1 = new Map<string, { source: string; kind: string }>(); for (const r of sources!.results as { name: string; source: string; kind: string }[]) if (!from1.has(r.name)) from1.set(r.name, r);
  const read = new Map((reading!.results as { name: string; most: number; seconds: number }[]).map(r => [r.name, r]));
  return all.filter(s => s.start >= from || !s.done).sort((a, b) => b.start - a.start).slice(0, 100).map(s => {
    const others = past.filter(o => o.name !== s.name), age = Math.min(24, (now - s.start) / HOUR), h = Math.min(23, Math.floor(age));
    const usual = others.length >= MIN_STORIES ? Array.from({ length: 25 }, (_, i) => median(others.map(o => o.sum[i]!))) : null;
    return {
      name: s.name, title: s.title, start: s.start, age, views: s.sum[24]!, usual: usual && usual[h]! + (usual[h + 1]! - usual[h]!) * (age - h),
      // The hour that is still running has no end point yet.
      curve: s.sum.slice(0, s.done ? 25 : h + 1), usualCurve: usual, source: from1.get(s.name)?.source ?? null, kind: from1.get(s.name)?.kind ?? null, most: read.get(s.name)?.most ?? null, seconds: read.get(s.name)?.seconds ?? null,
    };
  });
}

// Keeps reports that read a lot, and stops the dashboard before it uses up the database's daily allowance: past that, visits can't be stored either.
const MINUTES = 15, ENOUGH = 2000;
/** Shares of the day's reads: the owner's reports, each account's, and shared links. The rest is for counting and the hourly check. */
const SHARE = { owner: 0.55, account: 0.08, link: 0.06 };
export class Resting extends Error {}
/** The free plan's day ends at midnight UTC. */
const box = (who: string, now: number) => `reads:${new Date(now).toISOString().slice(0, 10)}:${who}`;

/** Counts the rows that a request reads. D1 reports them with every answer. */
export function meter(db: D1Database): { db: D1Database; read(): number } {
  let n = 0; const count = <T extends { meta?: { rows_read?: number } }>(r: T): T => { n += r.meta?.rows_read ?? 0; return r; };
  type Statement = { real: D1PreparedStatement; bind(...a: unknown[]): Statement; all(): Promise<D1Result>; run(): Promise<D1Result> };
  const wrap = (real: D1PreparedStatement): Statement => ({ real, bind: (...a) => wrap(real.bind(...a)), all: async () => count(await real.all()), run: async () => count(await real.run()) });
  return { db: { prepare: (sql: string) => wrap(db.prepare(sql)), batch: async (l: unknown[]) => (await db.batch((l as Statement[]).map(s => s.real))).map(count) } as unknown as D1Database, read: () => n };
}
export type Ask = { /** says what is asked: report, period, page */ key: string; ids: string[]; /** when the period starts */ from: number; /** past the kept copy */ fresh: boolean; /** "" for the owner, an account's id, or "link" */ who: string; now: number; /** rows a day, 0 for no limit */ limit: number };
/** `make` gets a database that counts. Small sites are always fresh: their reports cost next to nothing. */
export async function keep<T>(db: D1Database, ask: Ask, make: (db: D1Database) => Promise<T>): Promise<T> {
  const { ids, who, now, limit } = ask, store = (globalThis as { caches?: { default?: Cache } }).caches?.default, mine = box(who || "owner", now);
  // An import or its removal changes past days at once.
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key = ?2 OR key IN (SELECT 'history:' || value FROM json_each(?1)) ORDER BY key").bind(JSON.stringify(ids), mine).all<{ key: string; value: string }>();
  const at = `https://kliqbaits.cache/report/${ask.key}/${encodeURIComponent(JSON.stringify([ids, results.filter(r => r.key !== mine).map(r => r.value)]))}`, old = async (key: string) => (await store?.match(key))?.json() as Promise<T> | undefined;
  if (!ask.fresh) { const had = await old(at); if (had) return had; }
  if (limit && Number(results.find(r => r.key === mine)?.value ?? 0) > limit * (who === "link" ? SHARE.link : who ? SHARE.account : SHARE.owner)) { const had = await old(at + "/last"); if (had) return had; throw new Resting(); }
  const m = meter(db), made = await make(m.db);
  if (m.read()) await db.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + ?2").bind(mine, m.read()).run();
  if (store && m.read() >= ENOUGH) { const body = JSON.stringify(made), put = (key: string, minutes: number) => store.put(key, new Response(body, { headers: { "cache-control": `max-age=${minutes * 60}` } })); await Promise.all([m.read() >= 10 * ENOUGH && put(at, MINUTES), put(at + "/last", 1440)]); }
  return made;
}
/** Nightly: yesterday's counters are of no use. */
export async function forgetReads(db: D1Database, now: number): Promise<void> { await db.prepare("DELETE FROM settings WHERE key LIKE 'reads:%' AND key < ?").bind(box("", now)).run(); }

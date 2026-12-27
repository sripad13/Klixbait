// Keeps the reports that read a lot. The free plan stops the whole database, counting included, after 5 million rows a day.
const MINUTES = 15, ENOUGH = 2000;
/** `key` must say whose report it is and everything it depends on. Small sites are always fresh: their reports cost next to nothing. */
export async function keep<T>(db: D1Database, ids: string[], key: string, from: number, fresh: boolean, make: () => Promise<T>): Promise<T> {
  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default; if (!store) return make();
  // An import or its removal changes past days at once.
  const { results } = await db.prepare("SELECT value FROM settings WHERE key IN (SELECT 'history:' || value FROM json_each(?)) ORDER BY key").bind(JSON.stringify(ids)).all<{ value: string }>();
  const at = `https://kliqbaits.cache/report/${key}/${encodeURIComponent(JSON.stringify([ids, results.map(r => r.value)]))}`;
  if (!fresh) { const had = await store.match(at); if (had) return had.json(); }
  const made = await make();
  const { results: many } = await db.prepare("SELECT count(*) AS n FROM (SELECT 1 FROM events WHERE site_id IN (SELECT value FROM json_each(?1)) AND received_at >= ?2 LIMIT ?3)").bind(JSON.stringify(ids), from, ENOUGH).all<{ n: number }>();
  if (many[0]!.n >= ENOUGH) await store.put(at, new Response(JSON.stringify(made), { headers: { "cache-control": `max-age=${MINUTES * 60}` } }));
  return made;
}

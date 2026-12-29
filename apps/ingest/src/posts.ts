// Links for posts: each gets its own tag, so two posts about the same story on the same app can be told apart.
import type { Env } from "./index.ts";
import { fits, originOf } from "./index.ts";
import { HUMAN, markOwn, SITES } from "./report.ts";
import type { Post, PostResult } from "./types.ts";
const HOUR = 3_600_000, MOST = 500;
/** What goes into utm_source, and what the place is called. */
export const PLACES: Record<string, string> = { x: "X", instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp", telegram: "Telegram", reddit: "Reddit", threads: "Threads", linkedin: "LinkedIn", youtube: "YouTube", newsletter: "Newsletter", other: "Other" };
export const isTag = (v: unknown): v is string => typeof v === "string" && /^kb-[a-z0-9]{6}$/.test(v);

/** "/story/", "games.example.com/solo-run/" or a whole address → the page as the dashboard names it, or undefined if it isn't on one of these sites. */
export function pageOf(text: unknown, all: Env["SITES"], ids: string[]): string | undefined {
  if (typeof text !== "string" || !text.trim() || text.length > 1200) return undefined; const t = text.trim();
  try {
    const u = new URL(t.startsWith("/") ? originOf(all[ids[0]!]!) + t : /^https?:\/\//i.test(t) ? t.replace(/^http:/i, "https:") : "https://" + t), site = ids.find(i => fits(all[i]!, u.origin));
    return site && u.pathname.length <= 1024 ? (site === ids[0] ? "" : new URL(originOf(all[site]!)).host) + u.pathname : undefined;
  } catch { return undefined; }
}
export function linkOf(p: Pick<Post, "id" | "page" | "place">, all: Env["SITES"], main: string): string {
  const medium = p.place === "newsletter" ? "email" : p.place === "other" ? "link" : "social";
  return `${p.page.startsWith("/") ? originOf(all[main]!) : "https://"}${p.page}?utm_source=${p.place}&utm_medium=${medium}&utm_campaign=${p.id}`;
}
export async function addPost(db: D1Database, all: Env["SITES"], ids: string[], body: unknown, now: number): Promise<(Post & { link: string }) | { error: string }> {
  const b = (body ?? {}) as Record<string, unknown>, page = pageOf(b.page, all, ids), note = typeof b.note === "string" ? b.note.trim() : ""; if (!page) return { error: "bad_page" };
  if (typeof b.place !== "string" || !Object.hasOwn(PLACES, b.place) || note.length > 80) return { error: "bad_post" };
  const id = "kb-" + [...crypto.getRandomValues(new Uint8Array(6))].map(x => "abcdefghijkmnpqrstuvwxyz23456789"[x % 32]).join(""), post: Post = { id, page, place: b.place, note: note || null, created: now };
  const done = await db.prepare(`INSERT OR IGNORE INTO posts (site_id, id, page, place, note, created) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT count(*) FROM posts WHERE site_id = ?1) < ${MOST}`).bind(ids[0], id, page, post.place, post.note, now).run();
  return done.meta.changes ? { ...post, link: linkOf(post, all, ids[0]!) } : { error: "too_many_posts" };
}
/** Reads only visits that carry a tag, so it costs next to nothing however busy the site is. */
export async function posts(db: D1Database, all: Env["SITES"], ids: string[], from: number, to: number): Promise<PostResult[]> {
  const { results: list } = await db.prepare("SELECT id, page, place, note, created FROM posts WHERE site_id = ?1 AND created <= ?2 ORDER BY created DESC").bind(ids[0], to).all<Post>(); if (!list.length) return [];
  const run = (sql: string) => db.prepare(sql).bind(JSON.stringify(ids), from, to, JSON.stringify(list.map(p => p.id))), tagged = "campaign IS NOT NULL AND campaign IN (SELECT value FROM json_each(?4))";
  const [came, read] = await db.batch<Record<string, number | string | null>>([
    run(`SELECT campaign AS id, count(DISTINCT CASE WHEN event_type = 'pageview' THEN session_id END) AS visits, sum(event_name = 'game_start') AS starts FROM events INDEXED BY events_campaign WHERE ${SITES} AND ${tagged} AND received_at >= ?2 AND received_at <= ?3 AND ${HUMAN} GROUP BY 1`),
    run(`SELECT campaign AS id, avg(seconds) AS seconds, avg(scroll >= 75) AS most FROM leaves INDEXED BY leaves_campaign WHERE ${SITES} AND ${tagged} AND at >= ?2 AND at <= ?3 GROUP BY 1`),
  ]);
  const by = (l: typeof came) => new Map(l!.results.map(r => [r.id, r])), v = by(came), r = by(read);
  return list.map(p => ({ ...p, link: linkOf(p, all, ids[0]!), visits: Number(v.get(p.id)?.visits ?? 0), starts: Number(v.get(p.id)?.starts ?? 0), seconds: r.get(p.id)?.seconds as number ?? null, most: r.get(p.id)?.most as number ?? null })).sort((a, b) => b.visits - a.visits || b.created - a.created);
}

/** One sentence on where a page's visits of the last hour came from. Empty when nobody is left to ask. */
export async function why(db: D1Database, main: string, root: string, site: string, path: string, now: number): Promise<string> {
  // A visit's source is on its first page, which may be older than the hour.
  const { results } = await db.prepare(`WITH v AS (SELECT session_id, min(client_ts), coalesce(source, 'Direct') AS name, coalesce(source_kind, 'direct') AS kind, campaign FROM events WHERE site_id = ?1 AND received_at > ?2 AND received_at <= ?3 AND ${HUMAN} GROUP BY session_id)
    SELECT name, kind, campaign, count(*) AS n FROM v WHERE session_id IN (SELECT session_id FROM events WHERE site_id = ?1 AND received_at > ?4 AND received_at <= ?3 AND path = ?5 AND event_type = 'pageview') GROUP BY 1, 2, 3`).bind(site, now - 2 * HOUR, now, now - HOUR, path).all<{ name: string; kind: string; campaign: string | null; n: number }>();
  const all = results.reduce((a, r) => a + r.n, 0); if (!all) return "";
  const top = (key: (r: typeof results[number]) => string | null) => { const m = new Map<string, number>(); for (const r of results) { const k = key(r); if (k) m.set(k, (m.get(k) ?? 0) + r.n); } return [...m].sort((a, b) => b[1] - a[1])[0]; }, share = (n: number) => `${Math.round(n / all * 100)}%`;
  const tag = top(r => isTag(r.campaign) ? r.campaign : null);
  if (tag && tag[1] >= all / 3) {
    const p = (await db.prepare("SELECT place, note FROM posts WHERE site_id = ? AND id = ?").bind(main, tag[0]).all<Pick<Post, "place" | "note">>()).results[0];
    if (p) return `Your ${p.place === "other" ? "" : PLACES[p.place] + " "}${p.place === "newsletter" ? "link" : "post"}${p.note ? ` "${p.note}"` : ""} brought ${share(tag[1])} of the visits.`;
  }
  const kinds = new Map(markOwn(results, root).map(r => [r.name, r.kind])), [name, n] = top(r => r.name)!, own = kinds.get(name) === "own";
  if (name === "Direct") return n >= all / 2 ? `${share(n)} came without a source, which is usual for links in chats and apps.` : `Many came without a source (${share(n)}), the rest from several places.`;
  return n >= all / 2 ? `Mostly from ${own ? "your own site " : ""}${name} (${share(n)} of the visits).` : `From several places, most of all ${own ? "your own site " : ""}${name} (${share(n)}).`;
}

import type { Env } from "./index.ts";
import { fits } from "./index.ts";
import { dayOf, dayStart } from "./day.ts";
import { liveFrom } from "./reading.ts";
import { HUMAN, SITES } from "./report.ts";
import type { Bots, Count } from "./types.ts";

// Server companies: people rarely browse from there, programs do. Consumer relays (Cloudflare, Akamai, Fastly) are left out on purpose.
const NETWORKS: [RegExp, string][] = [
  [/amazon|\baws\b/i, "Amazon"], [/google cloud|google-cloud/i, "Google Cloud"], [/microsoft/i, "Microsoft"], [/digital ?ocean/i, "DigitalOcean"], [/\bovh/i, "OVH"], [/hetzner/i, "Hetzner"],
  [/alibaba|aliyun/i, "Alibaba"], [/tencent/i, "Tencent"], [/huawei cloud/i, "Huawei Cloud"], [/linode/i, "Linode"], [/vultr|choopa|constant company/i, "Vultr"], [/oracle/i, "Oracle"], [/contabo/i, "Contabo"], [/leaseweb/i, "Leaseweb"], [/scaleway/i, "Scaleway"], [/bytedance/i, "ByteDance"],
  [/hosting|data ?cent(er|re)|dedicated server|\bvps\b|colocation/i, "Other server companies"],
];
export const network = (owner: unknown) => typeof owner === "string" ? NETWORKS.find(([test]) => test.test(owner))?.[1] : undefined;

/** What the browser saw by the time it sent an event: a touch, key or pointer; five seconds of being looked at; or neither. */
export type Life = "input" | "stay" | "quiet" | "auto";
export const isLife = (v: unknown): v is Life => v === "input" || v === "stay" || v === "quiet" || v === "auto";
/** Trackers from before this check send nothing, and get the benefit of the doubt. */
export function verdict(by: Life | undefined, owner: unknown): string | undefined {
  if (by === "auto") return "auto";
  const from = by === "quiet" || by === "stay" ? network(owner) : undefined;
  return from ? "network " + from : by === "quiet" ? "quiet" : undefined;
}

export type Alive = { site: string; ids: string[]; input: boolean };
export function validAlive(value: unknown, origin: string, sites: Env["SITES"]): value is Alive {
  const a = value as Partial<Alive> | null;
  return !!a && typeof a === "object" && typeof a.site === "string" && Object.hasOwn(sites, a.site) && fits(sites[a.site]!, origin) && typeof a.input === "boolean" &&
    Array.isArray(a.ids) && a.ids.length > 0 && a.ids.length <= 20 && a.ids.every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(id));
}
/** Someone is there after all. Only a real touch clears a visit from a server company; that is how a VPN user looks. */
export async function clear(db: D1Database, a: Alive): Promise<void> {
  await db.prepare(`UPDATE events SET bot = NULL WHERE site_id = ?1 AND event_id IN (SELECT value FROM json_each(?2)) AND (bot IN ('quiet', 'still')${a.input ? " OR bot LIKE 'network %'" : ""})`).bind(a.site, JSON.stringify(a.ids)).run();
}
/** Hourly: half an hour without a sign of life settles it. Once a day it looks further back, in case the timer missed some hours. */
export async function settle(db: D1Database, sites: string[], now: number): Promise<void> {
  const back = new Date(now).getUTCHours() === 3 ? 72 : 4;
  for (const site of sites) await db.prepare("UPDATE events SET bot = 'still' WHERE site_id = ?1 AND received_at > ?2 AND received_at < ?3 AND bot = 'quiet'").bind(site, now - back * 3_600_000, now - 30 * 60_000).run();
}

const SUS = "WITH b AS MATERIALIZED (SELECT session_id, bot, path, event_type, country, source FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at < ?3 AND bot IS NOT NULL AND bot <> 'quiet') ";
const list = (kind: string, name: string, more = "") => `SELECT * FROM (SELECT 'bot' AS dim, ${name} AS name, '${kind}' AS kind, count(DISTINCT session_id) AS visits, 0 AS views, 0 AS bounces, 0 AS seconds, 0 AS timed FROM b WHERE ${name} IS NOT NULL ${more} GROUP BY 2 ORDER BY visits DESC, name LIMIT 50)`;
/** One day's suspected bots, in the shape of the daily totals. */
export const BOT_LISTS = [
  SUS + [list("all", "''"), list("kinds", "CASE WHEN bot LIKE 'network %' THEN 'network' ELSE bot END"), list("networks", "substr(bot, 9)", "AND bot LIKE 'network %'")].join(" UNION ALL "),
  SUS + [list("pages", "path", "AND event_type = 'pageview'"), list("countries", "country"), list("sources", "coalesce(source, 'Direct')")].join(" UNION ALL "),
];
export async function bots(db: D1Database, sites: string[], hosts: Record<string, string>, from: number, to: number, offset = 0): Promise<Bots> {
  const rows = [...(await db.prepare(`SELECT site_id, dim, name, kind, sum(visits) AS visits FROM daily WHERE ${SITES} AND dim IN ('bot', 'total') AND day >= ?2 AND day <= ?3 AND kind <> 'ga' GROUP BY 1, 2, 3, 4`).bind(JSON.stringify(sites), from === dayStart(dayOf(from, offset), offset) ? dayOf(from, offset) : "9999", dayOf(to, offset)).all<{ site_id: string; dim: string; name: string; kind: string; visits: number }>()).results];
  for (const [site, at] of await liveFrom(db, sites, from, offset)) if (at <= to) for (const { results } of await db.batch<{ dim: string; name: string; kind: string; visits: number }>([...BOT_LISTS.map(sql => db.prepare(sql).bind(site, at, to + 1)),
    db.prepare(`SELECT 'total' AS dim, '' AS name, '' AS kind, count(DISTINCT session_id) AS visits FROM events WHERE site_id = ?1 AND received_at >= ?2 AND received_at < ?3 AND ${HUMAN}`).bind(site, at, to + 1)])) rows.push(...results.map(r => ({ ...r, site_id: site })));
  const pick = (kind: string): Count[] => { const m = new Map<string, number>(); for (const r of rows) if (r.dim === "bot" && r.kind === kind) { const name = kind === "pages" && r.site_id !== sites[0] ? hosts[r.site_id] + r.name : r.name; m.set(name, (m.get(name) ?? 0) + r.visits); } return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, 20); };
  return { visits: pick("all")[0]?.n ?? 0, people: rows.filter(r => r.dim === "total").reduce((a, r) => a + r.visits, 0), kinds: pick("kinds"), networks: pick("networks"), pages: pick("pages"), countries: pick("countries"), sources: pick("sources") };
}

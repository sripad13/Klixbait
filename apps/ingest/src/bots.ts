import type { Env } from "./index.ts";
import { originOf } from "./index.ts";
import { PAGE, SITES } from "./report.ts";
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
  return !!a && typeof a === "object" && typeof a.site === "string" && Object.hasOwn(sites, a.site) && originOf(sites[a.site]!) === origin && typeof a.input === "boolean" &&
    Array.isArray(a.ids) && a.ids.length > 0 && a.ids.length <= 20 && a.ids.every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(id));
}
/** Someone is there after all. Only a real touch clears a visit from a server company; that is how a VPN user looks. */
export async function clear(db: D1Database, a: Alive): Promise<void> {
  await db.prepare(`UPDATE events SET bot = NULL WHERE site_id = ?1 AND event_id IN (SELECT value FROM json_each(?2)) AND (bot IN ('quiet', 'still')${a.input ? " OR bot LIKE 'network %'" : ""})`).bind(a.site, JSON.stringify(a.ids)).run();
}
/** Hourly: half an hour without a sign of life settles it. */
export async function settle(db: D1Database, sites: string[], now: number): Promise<void> {
  for (const site of sites) await db.prepare("UPDATE events SET bot = 'still' WHERE site_id = ?1 AND received_at > ?2 AND received_at < ?3 AND bot = 'quiet'").bind(site, now - 3 * 86_400_000, now - 30 * 60_000).run();
}

export async function bots(db: D1Database, sites: string[], from: number, to: number): Promise<Bots> {
  const where = `FROM events WHERE ${SITES} AND received_at >= ?2 AND received_at <= ?3`, sus = `${where} AND bot IS NOT NULL AND bot <> 'quiet'`;
  const list = (name: string, more = "") => `SELECT ${name} AS name, count(DISTINCT session_id) AS n ${sus} AND ${name} IS NOT NULL ${more} GROUP BY 1 ORDER BY n DESC, name LIMIT 20`;
  const res = await db.batch<Record<string, unknown>>([
    `SELECT count(DISTINCT session_id) AS n ${sus}`, `SELECT count(DISTINCT session_id) AS n ${where} AND (bot IS NULL OR bot = 'quiet')`,
    list("CASE WHEN bot LIKE 'network %' THEN 'network' ELSE bot END"), list("substr(bot, 9)", "AND bot LIKE 'network %'"), list(PAGE, "AND event_type = 'pageview'"), list("country"), list("coalesce(source, 'Direct')"),
  ].map(sql => db.prepare(sql).bind(JSON.stringify(sites), from, to)));
  const n = (i: number) => res[i]!.results[0]!.n as number, rows = (i: number) => res[i]!.results as unknown as Count[];
  return { visits: n(0), people: n(1), kinds: rows(2), networks: rows(3), pages: rows(4), countries: rows(5), sources: rows(6) };
}

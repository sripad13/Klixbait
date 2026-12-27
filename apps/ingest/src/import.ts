// History from Google Analytics: only for days before Kliqbaits counted its first visit, so nothing is ever counted twice.
import { sourceName } from "./context.ts";
import { googleReady, openBox, type GoogleEnv } from "./google.ts";
import { addDays, dayOf, dayPart, yearBefore } from "./history.ts";
import { originOf, type Site } from "./index.ts";
import type { Count, ImportState, Report, Totals } from "./types.ts";
const ADMIN = "https://analyticsadmin.googleapis.com/v1beta", DATA = "https://analyticsdata.googleapis.com/v1beta", DAY = 86_400_000, HOUR = 3_600_000;
export const MONTHS = 24;
/** Lists are kept per day for the views that count in days, and per month before that: the 12-month view needs no more, and it saves many rows. */
const DAILY_LISTS = 100, STORY_DAYS = 90, STORIES_AT_ONCE = 12;

type GaRow = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
type Ga = <T>(url: string, body?: unknown) => Promise<T | undefined>;
const caller = (access: string): Ga => async (url, body) => {
  const res = await fetch(url, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + access, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) { console.error("kliqbaits: Google Analytics said", res.status); return undefined; } return res.json();
};
const hostOf = (s: Site) => new URL(originOf(s)).hostname, plain = (h: string) => h.toLowerCase().replace(/^www\./, "");
const onHost = (host: string) => ({ filter: { fieldName: "hostName", inListFilter: { values: [plain(host), "www." + plain(host)] } } });
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
/** Kliqbaits' own first day for a site. That day and everything after it is never touched. Events go after 90 days, so the daily totals are asked too. */
async function firstDay(db: D1Database, site: string, offset: number, now: number): Promise<string> {
  const r = (await db.prepare("SELECT (SELECT min(received_at) FROM events WHERE site_id = ?1) AS at, (SELECT min(day) FROM daily WHERE site_id = ?1 AND dim = 'total' AND kind = '' AND visits > 0) AS day").bind(site).all<{ at: number | null; day: string | null }>()).results[0], first = dayOf(r?.at ?? now, offset);
  return r?.day && r.day < first ? r.day : first;
}
type Done = { from: string; to: string };
async function covered(db: D1Database, ids: string[]): Promise<Map<string, Done>> {
  const { results } = await db.prepare("SELECT substr(key, 9) AS id, value FROM settings WHERE key IN (SELECT 'history:' || value FROM json_each(?))").bind(JSON.stringify(ids)).all<{ id: string; value: string }>();
  return new Map(results.map(r => [r.id, JSON.parse(r.value) as Done]));
}

export async function importState(env: GoogleEnv, secret: string, sites: Record<string, Site>, ids: string[], user: string, now: number): Promise<ImportState> {
  const had = [...(await covered(env.DB, ids)).values()], done = had.length ? { from: had.map(h => h.from).sort()[0]!, to: had.map(h => h.to).sort().reverse()[0]! } : undefined;
  if (!googleReady(env)) return { state: "setup", done };
  const access = await openBox(env, secret, "ga:" + user); if (access === undefined) return { state: "connect", done }; if (!access) return { state: "reconnect", done };
  const ga = caller(access), list = await ga<{ accountSummaries?: { propertySummaries?: { property: string; displayName: string }[] }[] }>(ADMIN + "/accountSummaries?pageSize=200"); if (!list) return { state: "refused", done };
  // The property that saw the most visits on an address is the one that measured it.
  const props = (list.accountSummaries ?? []).flatMap(a => a.propertySummaries ?? []).slice(0, 25), best = new Map<string, { property: string; name: string; visits: number }>();
  const seen = await Promise.all(props.map(async p => [p, await ga<{ rows?: GaRow[] }>(`${DATA}/${p.property}:runReport`, { dateRanges: [{ startDate: MONTHS * 31 + "daysAgo", endDate: "yesterday" }], dimensions: [{ name: "hostName" }], metrics: [{ name: "sessions" }], limit: 200 })] as const));
  if (props.length && seen.every(([, r]) => !r)) return { state: "refused", done };
  for (const [p, r] of seen) {
    const per = new Map<string, number>(); for (const row of r?.rows ?? []) { const h = plain(row.dimensionValues![0]!.value); per.set(h, (per.get(h) ?? 0) + Number(row.metricValues![0]!.value)); }
    for (const id of ids) { const n = per.get(plain(hostOf(sites[id]!))) ?? 0; if (n > (best.get(id)?.visits ?? 0)) best.set(id, { property: p.property, name: p.displayName, visits: n }); }
  }
  const found = ids.filter(id => best.has(id)).map(id => ({ site: id, host: hostOf(sites[id]!), ...best.get(id)! })); return { state: found.length ? "ready" : "nothing", found, months: monthsBack(now), done };
}
/** Newest first, so the days people look at most arrive first. */
const monthsBack = (now: number) => { const d = new Date(now); return Array.from({ length: MONTHS + 1 }, (_, i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7)); };

const BROWSERS: [RegExp, string][] = [[/^edge/i, "Edge"], [/^opera/i, "Opera"], [/^samsung/i, "Samsung Internet"], [/^firefox/i, "Firefox"], [/^(chrome|android webview)/i, "Chrome"], [/^safari/i, "Safari"]];
const known = (v: string) => !!v && !v.startsWith("("); // "(not set)", "(other)" and the like
type Entry = { day: string; dim: string; name: string; kind: string; visits: number; views: number };
/** One list per Google report: its dimensions after the date, its metrics, and how a row reads here. */
const LISTS: { dim: string; by: string[]; keep: number; read(v: string[]): [string, string] | undefined }[] = [
  { dim: "page", by: ["pagePath"], keep: 40, read: ([p]) => p!.startsWith("/") && p!.length <= 1024 ? [p!, ""] : undefined },
  { dim: "source", by: ["sessionSource", "sessionMedium"], keep: 25, read: ([s, m]) => s === "(direct)" ? ["Direct", "direct"] : known(s!) ? sourceName(s!, !/^(organic|referral|social|\(|$)/i.test(m!)) : undefined },
  { dim: "country", by: ["countryId"], keep: 25, read: ([c]) => /^[A-Z]{2}$/.test(c!) ? [c!, ""] : undefined },
  { dim: "device", by: ["deviceCategory"], keep: 3, read: ([d]) => ["mobile", "desktop", "tablet"].includes(d!) ? [d!, ""] : undefined },
  { dim: "browser", by: ["browser"], keep: 8, read: ([b]) => known(b!) ? [BROWSERS.find(([t]) => t.test(b!))?.[1] ?? "Other", ""] : undefined },
  { dim: "entry", by: ["landingPage"], keep: 25, read: ([p]) => p!.startsWith("/") && p!.length <= 1024 ? [p!, ""] : undefined },
  { dim: "campaign", by: ["sessionCampaignName"], keep: 10, read: ([c]) => known(c!) ? [c!.slice(0, 120), ""] : undefined },
];
/** One month of one site. Doing it again replaces it. */
export async function importMonth(env: GoogleEnv, access: string, id: string, site: Site, property: string, month: string, offset: number, now: number): Promise<number | undefined> {
  const cut = await firstDay(env.DB, id, offset, now), first = month + "-01", last = [addDays(first, new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() - 1), addDays(cut, -1)].sort()[0]!; if (last < first) return 0;
  const byDay = last >= addDays(dayOf(now, offset), -DAILY_LISTS), ga = caller(access), ask = (by: string[], limit: number) => ({ dateRanges: [{ startDate: first, endDate: last }], dimensions: by.map(name => ({ name })), metrics: [{ name: "sessions" }, { name: "screenPageViews" }], dimensionFilter: onHost(hostOf(site)), orderBys: [{ metric: { metricName: by.includes("pagePath") ? "screenPageViews" : "sessions" }, desc: true }], limit });
  const asks = [ask(["date"], 40), ...LISTS.map(l => ask(byDay ? ["date", ...l.by] : l.by, byDay ? l.keep * 31 * 2 : l.keep * 4))];
  const answers = (await Promise.all([asks.slice(0, 4), asks.slice(4)].map(requests => ga<{ reports?: { rows?: GaRow[] }[] }>(`${DATA}/${property}:batchRunReports`, { requests })))).map(a => a?.reports);
  if (answers.some(a => !a)) return undefined;
  const reports = answers.flatMap(a => a!), entries: Entry[] = [];
  for (const r of reports[0]?.rows ?? []) entries.push({ day: day(r.dimensionValues![0]!.value), dim: "total", name: "", kind: "ga", visits: Number(r.metricValues![0]!.value), views: Number(r.metricValues![1]!.value) });
  LISTS.forEach((l, i) => {
    const sums = new Map<string, Entry>(), per = new Map<string, number>();
    for (const r of reports[i + 1]?.rows ?? []) {
      const v = r.dimensionValues!.map(x => x.value), on = byDay ? day(v.shift()!) : first, name = l.read(v); if (!name) continue;
      const key = [on, ...name].join("\n"), n = Number(r.metricValues![0]!.value), views = l.dim === "page" ? Number(r.metricValues![1]!.value) : 0, had = sums.get(key);
      if (had) { had.visits += n; had.views += views; } else { const k = (per.get(on) ?? 0) + 1; if (k > (byDay ? l.keep : l.keep * 4)) continue; per.set(on, k); sums.set(key, { day: on, dim: l.dim, name: name[0], kind: name[1], visits: n, views }); }
    }
    entries.push(...sums.values());
  });
  const had = (await covered(env.DB, [id])).get(id), total = entries.filter(e => e.dim === "total"), from = [had?.from, total.map(e => e.day).sort()[0]].filter(Boolean).sort()[0];
  const save = [env.DB.prepare("DELETE FROM daily WHERE site_id = ?1 AND day >= ?2 AND day <= ?3").bind(id, first, last)];
  if (entries.length) save.push(env.DB.prepare("INSERT OR REPLACE INTO daily (site_id, dim, day, name, kind, visits, views, bounces, seconds, timed) SELECT ?1, value ->> 'dim', value ->> 'day', value ->> 'name', value ->> 'kind', value ->> 'visits', value ->> 'views', 0, 0, 0 FROM json_each(?2)").bind(id, JSON.stringify(entries)));
  if (from) save.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind("history:" + id, JSON.stringify({ from, to: addDays(cut, -1) } satisfies Done)));
  await env.DB.batch(save); return total.reduce((a, e) => a + e.visits, 0);
}

/** "2026120114" on the property's own clock → the moment it stands for. */
export function hourAt(text: string, zone: string): number {
  const guess = Date.UTC(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)), Number(text.slice(8, 10)));
  const away = (t: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map(x => [x.type, Number(x.value)])); return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - t; };
  return guess - away(guess - away(guess));
}
/** Reads only the top of a page: that is where its date and title are, and whole pages would cost too much time. */
async function headOf(url: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { "user-agent": "Kliqbaits import" } }); if (!res.ok || !res.body) return "";
    const reader = res.body.getReader(), text = new TextDecoder(); let out = "";
    while (out.length < 60_000) { const { done, value } = await reader.read(); if (done) break; out += text.decode(value, { stream: true }); if (out.includes("</head>")) break; }
    void reader.cancel().catch(() => {}); return out;
  } catch { return ""; }
}
const tidy = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&(apos|#x27);/g, "'").replace(/&amp;/g, "&").trim().slice(0, 200);
export function published(head: string): { day?: string; title?: string } {
  const meta = (p: string) => (head.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*>`, "i"))?.[0] ?? "").match(/content=(?:"([^"]*)"|'([^']*)')/i), born = meta("article:published_time") ?? head.match(/"datePublished"\s*:\s*"([^"]+)"/), title = meta("og:title") ?? head.match(/<title[^>]*>([^<]+)</i);
  const on = born?.[1] ?? born?.[2], text = title?.[1] ?? title?.[2]; return { day: on && /^\d{4}-\d\d-\d\d/.test(on) ? on.slice(0, 10) : undefined, title: text && tidy(text) };
}
/** Stories that came out in the last 90 days before Kliqbaits, a few per call. Returns how many are still to look at. */
export async function importStories(env: GoogleEnv, access: string, id: string, site: Site, property: string, part: number, offset: number, now: number): Promise<number | undefined> {
  const ga = caller(access), cut = await firstDay(env.DB, id, offset, now), to = addDays(cut, -1), from = addDays(dayOf(now, offset), -STORY_DAYS), early = addDays(from, -30), origin = originOf(site); if (to < from) return 0;
  const seen = await ga<{ rows?: GaRow[] }>(`${DATA}/${property}:runReport`, { dateRanges: [{ startDate: early, endDate: to }], dimensions: [{ name: "pagePath" }, { name: "date" }], metrics: [{ name: "screenPageViews" }], dimensionFilter: onHost(hostOf(site)), orderBys: [{ dimension: { dimensionName: "date" }, desc: true }], limit: 6_000 }); if (!seen) return undefined;
  const pages = new Map<string, { first: string; views: number }>();
  for (const r of seen.rows ?? []) { const [path, d] = r.dimensionValues!.map(v => v.value) as [string, string], on = day(d), had = pages.get(path), n = Number(r.metricValues![0]!.value); if (had) { had.views += n; if (on < had.first) had.first = on; } else pages.set(path, { first: on, views: n }); }
  // New in these days: nobody opened it in the month before. Its own publish date then says whether it is a story.
  const fresh = [...pages].filter(([p, v]) => v.first >= from && p.length > 1 && p.startsWith("/")).sort((a, b) => b[1].views - a[1].views).slice(0, 5 * STORIES_AT_ONCE), mine = fresh.slice(part * STORIES_AT_ONCE, (part + 1) * STORIES_AT_ONCE);
  const heads = await Promise.all(mine.map(async ([path, v]) => ({ path, first: v.first, ...published(await headOf(origin + path)) }))), born = heads.filter(h => h.day && Math.abs(Date.parse(h.day) - Date.parse(h.first)) <= DAY);
  if (born.length) {
    const [about, hours] = await Promise.all([ga<{ timeZone?: string }>(`${ADMIN}/${property}`), ga<{ rows?: GaRow[] }>(`${DATA}/${property}:runReport`, { dateRanges: [{ startDate: from, endDate: to }], dimensions: [{ name: "pagePath" }, { name: "dateHour" }], metrics: [{ name: "screenPageViews" }], dimensionFilter: { andGroup: { expressions: [onHost(hostOf(site)), { filter: { fieldName: "pagePath", inListFilter: { values: born.map(b => b.path), caseSensitive: true } } }] } }, limit: 50_000 })]);
    if (!about?.timeZone || !hours) return undefined;
    const rows = born.flatMap(b => {
      const at = (hours.rows ?? []).filter(r => r.dimensionValues![0]!.value === b.path).map(r => [hourAt(r.dimensionValues![1]!.value, about.timeZone!), Number(r.metricValues![0]!.value)] as const).sort((x, y) => x[0] - y[0]), start = at[0]?.[0];
      // A story still in its first day when Kliqbaits began would look cut short.
      if (start === undefined || dayOf(start + DAY, offset) >= cut) return []; const per = Array(24).fill(0) as number[]; for (const [t, n] of at) { const h = Math.round((t - start) / HOUR); if (h < 24) per[h] = n; }
      return [{ path: b.path, title: b.title ?? null, start, hours: per }];
    });
    if (rows.length) await env.DB.prepare("INSERT OR REPLACE INTO ga_stories (site_id, path, origin, title, start, hours) SELECT ?1, value ->> 'path', ?2, value ->> 'title', value ->> 'start', value ->> 'hours' FROM json_each(?3)").bind(id, origin, JSON.stringify(rows)).run();
  }
  return Math.max(0, fresh.length - (part + 1) * STORIES_AT_ONCE);
}
export async function forgetImport(db: D1Database, ids: string[]): Promise<void> {
  for (const [id, d] of await covered(db, ids)) await db.batch([db.prepare("DELETE FROM daily WHERE site_id = ? AND day <= ?").bind(id, d.to), db.prepare("DELETE FROM ga_stories WHERE site_id = ?").bind(id), db.prepare("DELETE FROM settings WHERE key = ?").bind("history:" + id)]);
}

/** Puts the imported days into a report that counts in days. `own` keeps Kliqbaits' own visits apart, for the figures Google has no equal of. */
export async function withImport(db: D1Database, ids: string[], hosts: Record<string, string>, r: Report, days: number, offset: number): Promise<Report> {
  const had = await covered(db, ids); if (!had.size || r.unit === "hour") return r; const to = [...had.values()].map(h => h.to).sort().reverse()[0]!;
  // One site may start here later than another; a day counts as imported only while none had started.
  const imported = [...had.values()].map(h => h.to).sort()[0]!, since = [...had.values()].map(h => h.from).sort()[0]!, none: Totals = { visits: 0, views: 0, bounces: 0, events: 0, seconds: null };
  const from = dayOf(r.from, offset), before = r.unit === "month" ? yearBefore(from) : addDays(from, -days);
  // An earlier period that Google only partly covers would make any growth look huge, so it isn't compared.
  const fair = (t: Totals) => since > before ? none : t;
  if (r.unit === "month") return { ...r, imported, since, previous: fair(r.previous) }; if (to < before) return r;
  const { results } = await db.prepare("SELECT site_id, dim, day, name, kind, visits, views FROM daily WHERE site_id IN (SELECT value FROM json_each(?1)) AND day >= ?2 AND day <= ?3 AND (day >= ?4 OR dim = 'total')").bind(JSON.stringify(ids), before, to, from).all<Entry & { site_id: string }>();
  const rows = results.filter(e => e.day <= (had.get(e.site_id)?.to ?? "")), now = rows.filter(e => e.day >= from), add = (t: Totals, list: Entry[]): Totals => ({ ...t, own: t.visits, visits: t.visits + list.reduce((a, e) => a + e.visits, 0), views: t.views + list.reduce((a, e) => a + e.views, 0) });
  // Today isn't over, so the period before starts equally late on its first day.
  const share = dayPart(r.to, offset), earlier = rows.filter(e => e.day < from && e.dim === "total").map(e => e.day === before ? { ...e, visits: Math.round(e.visits * share), views: Math.round(e.views * share) } : e);
  const totals = now.filter(e => e.dim === "total"), merge = <T extends Count>(list: T[], dim: string, limit = 50, by: "visits" | "views" = "visits"): T[] => {
    const out = new Map(list.map(x => [(x.kind ?? "") + " " + x.name, { ...x } as T & { visits?: number }]));
    for (const e of now) if (e.dim === dim) { const name = (dim === "page" || dim === "entry") && e.site_id !== ids[0] ? hosts[e.site_id] + e.name : e.name, key = e.kind + " " + name, x = out.get(key); if (x) { x.n += e[by]; if (dim === "page") x.visits! += e.visits; } else out.set(key, { name, n: e[by], ...(e.kind && { kind: e.kind }), ...(dim === "page" && { visits: e.visits }) } as unknown as T & { visits?: number }); }
    return [...out.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, limit);
  };
  const per = new Map<string, { visits: number; views: number }>(); for (const e of totals) { const d = per.get(e.day) ?? { visits: 0, views: 0 }; per.set(e.day, { visits: d.visits + e.visits, views: d.views + e.views }); }
  const sites = new Map(r.sites.map(s => [s.name, s.n])); for (const e of totals) sites.set(hosts[e.site_id]!, (sites.get(hosts[e.site_id]!) ?? 0) + e.visits);
  return { ...r, imported, since, totals: add(r.totals, totals), previous: fair(add(r.previous, earlier)), series: r.series.map(p => { const d = per.get(dayOf(p.t, offset)); return d ? { t: p.t, visits: p.visits + d.visits, views: p.views + d.views } : p; }),
    sources: merge(r.sources, "source"), campaigns: merge(r.campaigns, "campaign"), pages: merge(r.pages, "page", 1000, "views"), entries: merge(r.entries, "entry"), countries: merge(r.countries, "country"), devices: merge(r.devices, "device"), browsers: merge(r.browsers, "browser"), sites: [...sites].map(([name, n]) => ({ name, n })).filter(s => s.n).sort((a, b) => b.n - a.n) };
}

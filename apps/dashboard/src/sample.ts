// Invented data in the same shape as the API, used only by the sample build.
import { useEffect, useState } from "react";

import type { Alert, Games, GoalResult, Group, ImportState, Insights, LiveVisitor as Visitor, Note, Member, PageDetail, Report, SearchWords, Share, Story, Bots, Connection, PostResult } from "../../ingest/src/types";
import { daysIn, type Period } from "./Period";
const WINDOW_MS = 10 * 60_000;

const CITIES: [string, string, number, number, string, number][] = [
  ["New York", "US", 40.71, -74.01, "America/New_York", 4], ["Austin", "US", 30.27, -97.74, "America/Chicago", 3],
  ["Salinas", "US", 36.68, -121.66, "America/Los_Angeles", 2], ["Seattle", "US", 47.61, -122.33, "America/Los_Angeles", 2],
  ["Delhi", "IN", 28.61, 77.21, "Asia/Kolkata", 3], ["Pune", "IN", 18.52, 73.86, "Asia/Kolkata", 3], ["Bengaluru", "IN", 12.97, 77.59, "Asia/Kolkata", 2],
  ["Lagos", "NG", 6.52, 3.38, "Africa/Lagos", 4], ["Cairo", "EG", 30.04, 31.24, "Africa/Cairo", 3], ["London", "GB", 51.51, -0.13, "Europe/London", 3],
  ["Manchester", "GB", 53.48, -2.24, "Europe/London", 1], ["Quito", "EC", -0.18, -78.47, "America/Guayaquil", 2], ["São Paulo", "BR", -23.55, -46.63, "America/Sao_Paulo", 2],
  ["Buenos Aires", "AR", -34.6, -58.38, "America/Argentina/Buenos_Aires", 1], ["Bogotá", "CO", 4.71, -74.07, "America/Bogota", 1], ["Toronto", "CA", 43.65, -79.38, "America/Toronto", 1],
  ["Málaga", "ES", 36.72, -4.42, "Europe/Madrid", 2], ["Paris", "FR", 48.86, 2.35, "Europe/Paris", 1], ["Berlin", "DE", 52.52, 13.4, "Europe/Berlin", 2],
  ["Athens", "GR", 37.98, 23.73, "Europe/Athens", 1], ["Istanbul", "TR", 41.01, 28.98, "Europe/Istanbul", 1], ["Nairobi", "KE", -1.29, 36.82, "Africa/Nairobi", 1],
  ["Cape Town", "ZA", -33.92, 18.42, "Africa/Johannesburg", 1], ["Dubai", "AE", 25.2, 55.27, "Asia/Dubai", 2], ["Singapore", "SG", 1.35, 103.82, "Asia/Singapore", 1],
  ["Tokyo", "JP", 35.68, 139.69, "Asia/Tokyo", 2], ["Jakarta", "ID", -6.21, 106.85, "Asia/Jakarta", 1], ["Sydney", "AU", -33.87, 151.21, "Australia/Sydney", 1],
];
const PATHS = ["/", "/fpl-tips-gw15", "/man-united-transfer-news", "/f1-abu-dhabi-qualifying", "/barcelona-injury-update", "/premier-league-table", "/champions-league-fixtures", "/ipl-auction-tracker", "/fpl-captain-picks", "/newsletter", "/about"];
const SOURCES: [string, string][] = [["Google", "search"], ["Direct", "direct"], ["ChatGPT", "ai"], ["X", "social"], ["Google", "search"], ["Perplexity", "ai"], ["Bing", "search"], ["Reddit", "social"], ["Direct", "direct"], ["newsnow.co.uk", "referral"], ["DuckDuckGo", "search"], ["Claude", "ai"]];

const TITLES: Record<string, string> = { "/fpl-tips-gw15": "FPL tips for gameweek 15: who to captain and who to sell", "/man-united-transfer-news": "Man United transfer news: the latest on January", "/f1-abu-dhabi-qualifying": "Abu Dhabi qualifying: how the grid lines up", "/barcelona-injury-update": "Barcelona injury update before the Clasico", "/premier-league-table": "Premier League table and form guide", "/champions-league-fixtures": "Champions League fixtures and kick-off times", "/ipl-auction-tracker": "IPL auction tracker: every sale so far" };

let seed = 20261227;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)]!;
let serial = 0;

function visitor(c: (typeof CITIES)[number], lastAt: number): Visitor {
  const [source, kind] = pick(SOURCES);
  const steps = 1 + Math.floor(rnd() * 4);
  let at = lastAt; const trail: Visitor["trail"] = [];
  for (let i = 0; i < steps; i++) {
    let path = pick(PATHS); if (path === trail[0]?.path) path = "/fpl-tips-gw15" === path ? "/" : "/fpl-tips-gw15";
    trail.unshift({ path, at }); at -= 15_000 + rnd() * 100_000;
  }
  return { id: "s" + ++serial, city: c[0], cc: c[1], lat: c[2], lng: c[3], tz: c[4], source, kind, device: rnd() < 0.45 ? "mobile" : "desktop", trail };
}
const lastSeen = (v: Visitor) => v.trail[v.trail.length - 1]!.at;
const byRecent = (a: Visitor, b: Visitor) => lastSeen(b) - lastSeen(a);

function initial(): Visitor[] {
  const now = Date.now();
  return CITIES.flatMap(c => Array.from({ length: c[5] }, () => visitor(c, now - rnd() * rnd() * WINDOW_MS * 0.95))).sort(byRecent);
}

/** Simulates people arriving, moving between pages and timing out of the window. */
export function useSampleVisitors(onArrive: (v: Visitor) => void): Visitor[] {
  const [visitors, setVisitors] = useState(initial);
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      const arriving = rnd() < 0.45 ? visitor(pick(CITIES), now) : undefined;
      const mover = rnd(); const path = pick(PATHS);
      setVisitors(list => {
        const next = list.filter(v => now - lastSeen(v) < WINDOW_MS);
        const i = Math.floor(mover * next.length); const m = next[i];
        if (!arriving && m && m.trail[m.trail.length - 1]!.path !== path) next[i] = { ...m, trail: [...m.trail, { path, at: now }] };
        if (arriving) next.push(arriving);
        return next.sort(byRecent);
      });
      if (arriving) onArrive(arriving);
    }, 3500);
    return () => clearInterval(t);
  }, [onArrive]);
  return visitors;
}

const share = (total: number, list: [string, number, string?][]) => list.map(([name, part, kind]) => ({ name, kind, n: Math.round(total * part) }));
export function sampleReport(period: Period): Report {
  if (period === "365" || daysIn(period) > 92) {
    const r = sampleReport("90"), now = new Date(), series = Array.from({ length: 12 }, (_, i) => { const t = Date.UTC(now.getFullYear(), now.getMonth() - 11 + i, 15), visits = Math.round(41000 + i * 3400 + Math.sin(i * 1.7) * 7000) * (i === 11 ? now.getDate() / 31 : 1) | 0; return { t, visits, views: Math.round(visits * 2.35) }; });
    const visits = series.reduce((a, s) => a + s.visits, 0), views = series.reduce((a, s) => a + s.views, 0), k = visits / r.totals.visits, up = <T extends { n: number }>(l: T[]) => l.map(x => ({ ...x, n: Math.round(x.n * k) }));
    return { ...r, from: series[0]!.t, step: 30 * 86_400_000, unit: "month", series, totals: { ...r.totals, visits, views, bounces: Math.round(visits * .41) }, previous: { ...r.previous, visits: Math.round(visits / 1.62), views: Math.round(views / 1.7), bounces: Math.round(visits / 1.62 * .47) }, lastYear: null, sources: up(r.sources), campaigns: up(r.campaigns), pages: up(r.pages), entries: up(r.entries), exits: up(r.exits), events: up(r.events), countries: up(r.countries), devices: up(r.devices), browsers: up(r.browsers) };
  }
  const midnight = new Date().setHours(0, 0, 0, 0), dates = period.includes("..") ? period.split("..").map(d => +new Date(d + "T00:00:00")) as [number, number] : undefined, days = daysIn(period), hourly = days === 1, step = hourly ? 3_600_000 : 86_400_000;
  const over = period === "yesterday" || (!!dates && dates[1] < midnight), now = over ? (dates ? dates[1] : midnight - 86_400_000) + 86_400_000 - 1 : Date.now(), begin = new Date(now); if (hourly) begin.setMinutes(0, 0, 0); else begin.setHours(0, 0, 0, 0);
  const count = !hourly ? days : period === "1" || over ? 24 : begin.getHours() + 1, from = +begin - (count - 1) * step;
  const series = Array.from({ length: count }, (_, i) => {
    const t = from + i * step, d = new Date(t), wave = Math.sin(i * 12.9898) * 0.09 + Math.sin(i * 4.1) * 0.06;
    const busy = hourly ? 0.25 + 0.75 * Math.max(0, Math.sin((d.getHours() - 6) / 18 * Math.PI)) : (d.getDay() % 6 ? 0.86 : 1.18);
    const part = i === count - 1 ? Math.max(0.05, (now - t) / step) : 1;
    const visits = Math.round((hourly ? 210 : 2900) * busy * (0.78 + 0.32 * i / count + wave) * part);
    return { t, visits, views: Math.round(visits * (2.35 + wave)) };
  });
  const visits = series.reduce((a, s) => a + s.visits, 0), views = series.reduce((a, s) => a + s.views, 0);
  const pages = share(views, [["/fpl-tips-gw15", .17], ["/man-united-transfer-news", .13], ["/f1-abu-dhabi-qualifying", .1], ["/", .09], ["/barcelona-injury-update", .075], ["/premier-league-table", .07], ["/champions-league-fixtures", .055], ["/ipl-auction-tracker", .05], ["/fpl-captain-picks", .04], ["/newsletter", .02], ["/about", .008], ["/football/transfer-round-up", .03], ["/football/derby-preview", .02], ["games.thesportzine.com/ipl-auction/", .018], ["games.thesportzine.com/ipl-auction/room-k3v9p", .002], ["games.thesportzine.com/ipl-auction/room-m7t2d", .001], ["games.thesportzine.com/solo-run/", .012]]);
  return {
    from, to: now, over, step, began: Date.now() - 19 * 86_400_000, ...(days > 1 && { imported: new Date(now - 19 * 86_400_000).toISOString().slice(0, 10) }), unit: hourly ? "hour" : "day", series, sites: [], lastYear: hourly ? null : { visits: Math.round(visits / 1.71), views: Math.round(views / 1.8), bounces: 0, events: 0, seconds: 139 },
    totals: { visits, views, bounces: Math.round(visits * .41), events: Math.round(visits * .061), seconds: 168 },
    previous: { visits: Math.round(visits / 1.184), views: Math.round(views / 1.217), bounces: Math.round(visits / 1.184 * .45), events: Math.round(visits * .061 / 1.093), seconds: 151 },
    sources: share(visits, [["Google", .401, "search"], ["Direct", .2, "direct"], ["X", .114, "social"], ["Facebook", .074, "social"], ["Instagram", .054, "social"], ["ChatGPT", .042, "ai"], ["Reddit", .031, "social"], ["Bing", .024, "search"], ["Perplexity", .019, "ai"], ["newsnow.co.uk", .016, "referral"], ["mufc.thesportzine.com", .015, "own"], ["games.thesportzine.com", .008, "own"], ["Gemini", .012, "ai"], ["Claude", .009, "ai"], ["Copilot", .004, "ai"]]),
    campaigns: share(visits, [["gw15-newsletter", .038], ["transfer-window", .024], ["abu-dhabi-live", .013]]),
    pages: pages.map(p => ({ ...p, visits: Math.round(p.n * .72), title: TITLES[p.name] })),
    entries: share(visits, [["/fpl-tips-gw15", .24], ["/man-united-transfer-news", .19], ["/", .14], ["/f1-abu-dhabi-qualifying", .13], ["/premier-league-table", .09], ["/barcelona-injury-update", .08], ["/ipl-auction-tracker", .06]]),
    exits: share(visits, [["/fpl-tips-gw15", .21], ["/", .16], ["/man-united-transfer-news", .15], ["/f1-abu-dhabi-qualifying", .12], ["/premier-league-table", .1], ["/barcelona-injury-update", .09]]),
    events: share(visits, [["game_start", .158], ["game_end", .122], ["newsletter_signup", .031], ["video_play", .021], ["share_article", .009]]),
    countries: share(visits, [["IN", .29], ["GB", .21], ["US", .16], ["NG", .09], ["KE", .045], ["ZA", .038], ["AE", .033], ["AU", .028], ["ES", .024], ["BR", .02], ["SG", .015], ["DE", .013]]),
    devices: share(visits, [["mobile", .71], ["desktop", .26], ["tablet", .03]]),
    browsers: share(visits, [["Chrome", .58], ["Safari", .24], ["Samsung Internet", .07], ["Firefox", .05], ["Edge", .04], ["Opera", .02]]),
    readers: share(visits, [["new", .43], ["same", .11], ["next", .09], ["week", .08], ["month", .04], ["longer", .02]]),
  };
}

const G = "games.thesportzine.com/";
export function sampleData(path: string): unknown {
  const [what, search] = path.split("?") as [string, string?], q = new URLSearchParams(search), period = q.get("period") ?? "30", days = daysIn(period), r = sampleReport(period), now = Date.now();
  if (what === "insights") {
    const depth = [71, 58, 64, 47, 62, 55, 49, 66, 74, 38, 41, 60, 57, 63, 44, 40, 69], group = (name: string, pages: number, n: number, scroll: number, most: number, seconds: number): Group => ({ name, pages, n: Math.round(r.totals.views * n), visits: Math.round(r.totals.visits * n), scroll, most, seconds });
    return { pages: r.pages.map((p, i) => ({ name: p.name, n: Math.round(p.n * .93), scroll: depth[i] ?? 50, most: ((depth[i] ?? 50) - 18) / 100, seconds: 40 + (i * 37) % 130, lcp: 1300 + (i * 811) % 3400, timed: Math.round(p.n * .6) })), speed: { lcp: 2140, timed: Math.round(r.totals.views * .6) },
      authors: [group("Asha Menon", 34, .31, 68, .52, 142), group("Ravi Kulkarni", 41, .26, 57, .39, 96), group("Tom Whitfield", 18, .14, 61, .44, 118), group("Leena Dsouza", 12, .07, 73, .6, 171)],
      sections: [group("Football", 61, .46, 62, .45, 121), group("F1", 22, .17, 66, .5, 134), group("Cricket", 19, .12, 54, .36, 88), group("Fantasy", 9, .19, 71, .57, 150)],
      ages: [group("First day", 14, .34, 66, .5, 128), group("First week", 38, .29, 63, .46, 121), group("First month", 61, .16, 59, .41, 104), group("First year", 212, .14, 52, .34, 88), group("Older", 340, .07, 48, .29, 74)],
      stuck: [{ name: "/premier-league-table", rage: 61, dead: 148, views: 11800 }, { name: "/", rage: 22, dead: 35, views: 15200 }, { name: G + "ipl-auction/", rage: 19, dead: 4, views: 3100 }],
      missing: [{ name: "/fpl-tips-gw14", n: 212, at: now - 3_600_000, source: "thesportzine.com/fpl-tips-gw15" }, { name: "/football/old-derby-preview", n: 47, at: now - 86_400_000, source: "google.com/" }, { name: "/f1/calender", n: 19, at: now - 2 * 86_400_000, source: null }] } satisfies Insights;
  }
  if (what === "games") return ([["solo-run/", 2140, 5210, 4480, 610, 2010, 870], ["save-manchester-united/", 1730, 2280, 1120, 402, 420, 310], ["ipl-auction/", 960, 1090, 610, 288, 104, 90], ["penalty-shootout/", 880, 2640, 2390, 141, 1500, 560], ["football-chess/", 410, 690, 470, 38, 210, 140], ["guess-the-player/", 390, 390, 351, 22, 0, 0]] as const).map(([p, players, starts, ends, shares, replays, repeaters]) => ({ name: G + p, visits: Math.round(players * 1.3), players, starts, ends, shares, replays, repeaters })) .sort((a, b) => b.starts - a.starts) satisfies Games;
  if (what === "goals") return [{ id: "g1", name: "Newsletter sign-ups", kind: "event", target: "newsletter_signup", visits: r.totals.visits, reached: Math.round(r.totals.visits * .031), sources: [["Google", "search", .018], ["ChatGPT", "ai", .071], ["X", "social", .024], ["Direct", "direct", .052]].map(([name, kind, rate], i) => { const v = r.sources.find(s => s.name === name)!.n; return { name: name as string, kind: kind as string, visits: v, n: Math.round(v * (rate as number)) + i }; }).sort((a, b) => b.n - a.n) }, { id: "g2", name: "Played Solo Run", kind: "page", target: G + "solo-run/*", visits: r.totals.visits, reached: Math.round(r.totals.visits * .044), sources: [{ name: "Direct", kind: "direct", visits: 15000, n: 1510 }, { name: "Instagram", kind: "social", visits: 4100, n: 820 }] }] satisfies GoalResult[];
  if (what === "history") { const d = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10); return { state: "connect", done: { from: d(641), to: d(19) } } satisfies ImportState; }
  if (what === "alerts") return [{ id: "a1", at: now - 42 * 60_000, kind: "rise", title: "A page is taking off", detail: "/man-united-transfer-news had 412 views in the last hour. Mostly from Reddit (63% of the visits)." }, { id: "a2", at: now - 30 * 3_600_000, kind: "drop", title: "games.thesportzine.com is much quieter than usual", detail: "61 views in 6 hours, against about 240 normally." }, { id: "a3", at: now - 6 * 86_400_000, kind: "week", title: "Your week", detail: "18,204 visits, 12% more than the week before. Most read: /fpl-tips-gw15. Biggest source: Google." }] satisfies Alert[];
  if (what === "notes") { const d = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10); return [{ id: "n1", day: d(8), text: "New homepage" }, { id: "n2", day: d(1), text: "Transfer story shared by a fan page" }, { id: "n3", day: d(70), text: "Google core update" }] satisfies Note[]; }
  if (what === "people") return [{ id: "1", email: "ravi@example.com", verified: 1, provider: "google", created: now - 6 * 86_400_000, origin: "https://ravisgarage.example" }, { id: "2", email: "meera@example.com", verified: 0, provider: "email", created: now - 2 * 86_400_000, origin: null }] satisfies Member[];
  if (what === "bots") { const n = Math.round(r.totals.visits * .092), part = (l: [string, number][]) => l.map(([name, p]) => ({ name, n: Math.round(n * p) })); return { visits: n, people: r.totals.visits, kinds: part([["network", .58], ["still", .31], ["auto", .11]]), networks: part([["Amazon", .21], ["Google Cloud", .12], ["DigitalOcean", .09], ["Hetzner", .07], ["Alibaba", .05], ["OVH", .04]]), pages: part([["/", .38], ["/premier-league-table", .16], ["/fpl-tips-gw15", .11], ["/champions-league-fixtures", .08]]), countries: part([["US", .46], ["DE", .14], ["SG", .12], ["CN", .09], ["IE", .06]]), sources: [] } satisfies Bots; }
  if (what === "stories") {
    const grow = (total: number, k: number) => Array.from({ length: 25 }, (_, h) => Math.round(total * (1 - Math.exp(-h / k)) / (1 - Math.exp(-24 / k)))), usual = grow(2100, 9), H = 3_600_000;
    const story = (name: string, ago: number, total: number, k: number, source: string, kind: string, most: number, seconds: number): Story => { const age = Math.min(24, ago), c = grow(total, k), h = Math.min(23, Math.floor(age)), at = (l: number[]) => l[h]! + (l[h + 1]! - l[h]!) * (age - h); return { name, title: TITLES[name] ?? null, start: now - ago * H, age, views: Math.round(at(c)), usual: at(usual), curve: c.slice(0, ago >= 24 ? 25 : h + 1), usualCurve: usual, source, kind, most, seconds }; };
    return [story("/man-united-transfer-news", 5.4, 6900, 8, "Google", "search", .4, 77), story("/barcelona-injury-update", 9.2, 1450, 10, "X", "social", .44, 58), story("/fpl-tips-gw15", 31, 7800, 9, "Google", "search", .53, 128), story("/f1-abu-dhabi-qualifying", 52, 4100, 7, "Google", "search", .46, 114), story("/football/derby-preview", 80, 1230, 10, "Facebook", "social", .39, 91), story("/fpl-captain-picks", 101, 2190, 9, "Instagram", "social", .56, 102), story("/football/transfer-round-up", 126, 900, 11, "Direct", "direct", .33, 64)] satisfies Story[];
  }
  if (what === "search") {
    const w = (name: string, clicks: number, rate: number, position: number) => ({ name, clicks: Math.round(clicks * days / 30), shown: Math.round(clicks / rate * days / 30), position }), day = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10);
    return { state: "ready", from: day(days + 2), to: day(3), total: w("", 31400, .046, 8.2), before: w("", 27100, .043, 8.9), discover: Math.round(18600 * days / 30), news: Math.round(2900 * days / 30),
      words: [w("fpl tips gw15", 4120, .11, 2.3), w("man united transfer news", 3380, .061, 3.1), w("abu dhabi qualifying time", 2240, .092, 2.8), w("premier league table", 1310, .009, 9.4), w("barcelona injury news", 1190, .048, 4.6), w("fpl captain gw15", 980, .083, 3.4), w("ipl auction 2027 live", 940, .031, 6.8), w("who won the derby", 610, .019, 7.9), w("champions league fixtures", 540, .006, 11.2)],
      pages: [w("/fpl-tips-gw15", 6900, .094, 2.9), w("/man-united-transfer-news", 5200, .058, 3.6), w("/f1-abu-dhabi-qualifying", 3900, .081, 3.1), w("/premier-league-table", 2100, .012, 9.1), w("/barcelona-injury-update", 1800, .046, 4.9)] } satisfies SearchWords;
  }
  if (what === "connections") return [{ id: "c1", name: "Claude", host: "claude.ai", created: now - 3 * 86_400_000, used: now - 2 * 3_600_000 }] satisfies Connection[];
  if (what === "posts") return ([["/man-united-transfer-news", "x", "Evening thread", 5, 1840, .47, 92, 0], ["/fpl-tips-gw15", "whatsapp", "FPL group", 28, 960, .61, 141, 0], [G + "solo-run/", "instagram", "Story with the swipe-up", 50, 720, null, 63, 655], ["/fpl-tips-gw15", "newsletter", "Friday mail", 74, 610, .66, 158, 0], ["/man-united-transfer-news", "x", "Second try, new headline", 3, 390, .35, 61, 0], ["/f1-abu-dhabi-qualifying", "reddit", null, 98, 85, .52, 120, 0]] as [string, string, string | null, number, number, number | null, number, number][]).map(([page, place, note, h, visits, most, seconds, starts], i) => { const id = "kb-samp0" + (i + 1), k = Math.min(1, days / 7); return { id, page, place, note, created: now - h * 3_600_000, link: `https://${page.startsWith("/") ? "thesportzine.com" : ""}${page}?utm_source=${place}&utm_medium=social&utm_campaign=${id}`, visits: Math.round(visits * k), starts: Math.round(starts * k), seconds, most }; }) satisfies PostResult[];
  if (what === "shares") return [{ id: "s1", name: "Kit sponsor", created: now - 9 * 86_400_000 }] satisfies Share[];
  const name = q.get("name") || "/", page = r.pages.find(p => p.name === name) ?? r.pages[0]!;
  const seen = (n: number, bend: number) => ({ n, seconds: 128, reach: Array.from({ length: 101 }, (_, p) => Math.round((p < 14 ? 100 : 100 * (1 - ((p - 14) / 86) ** bend * .82)) * 10) / 10), taps: Array.from({ length: 420 }, (_, i) => { const at = [[-60, 900], [80, 3100], [0, 5200], [-90, 8600], [10, 9300]][i % 5]!; return [Math.round(at[0]! + Math.sin(i * 7.3) * 38), Math.round(at[1]! + Math.cos(i * 3.1) * 130)] as [number, number]; }), rage: Array.from({ length: 24 }, (_, i) => [Math.round(-60 + Math.sin(i * 5) * 14), Math.round(900 + Math.cos(i * 3) * 40)] as [number, number]), dead: Array.from({ length: 40 }, (_, i) => [Math.round(80 + Math.sin(i * 5) * 20), Math.round(3100 + Math.cos(i * 3) * 60)] as [number, number]) });
  return { name, url: "https://example.com" + name, title: "FPL tips for gameweek 15: who to captain and who to sell", views: page.n, visits: page.visits, phone: seen(Math.round(page.n * .7), 1.1), wide: seen(Math.round(page.n * .22), 1.7),
    before: [{ name: null, n: Math.round(page.visits * .61) }, { name: "/", n: Math.round(page.visits * .17) }, { name: "/fpl-captain-picks", n: Math.round(page.visits * .08) }], after: [{ name: null, n: Math.round(page.visits * .57) }, { name: "/fpl-captain-picks", n: Math.round(page.visits * .19) }, { name: "/premier-league-table", n: Math.round(page.visits * .09) }], out: [{ name: G + "solo-run/", n: Math.round(page.visits * .06) }] } satisfies PageDetail;
}

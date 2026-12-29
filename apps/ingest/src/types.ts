// The dashboard API. Shared with apps/dashboard, so keep it free of Workers types.
export type Count = { name: string; kind?: string | null; n: number };
export type Totals = { visits: number; views: number; /** visits with one page and nothing else */ bounces: number; events: number; seconds: number | null; /** visits Kliqbaits counted itself, when some of `visits` were imported; bounces only make sense against these */ own?: number };
export type Report = {
  from: number; to: number; step: number; unit: "hour" | "day" | "month"; totals: Totals; previous: Totals; /** the same days a year earlier, once there is a year of history */ lastYear: Totals | null; /** the last day that came only from Google Analytics, and the first */ imported?: string; since?: string; /** the first visit counted here, null if there is none yet */ began?: number | null; /** the period lies in the past */ over?: boolean;
  series: { t: number; visits: number; views: number }[];
  /** Visits per web address: one entry unless other sites are reported inside this one. */ sites: Count[];
  sources: Count[]; campaigns: Count[]; pages: (Count & { visits: number; /** as the page calls itself; missing in the 12-month view */ title?: string | null })[]; entries: Count[]; exits: Count[]; events: Count[]; countries: Count[]; devices: Count[]; browsers: Count[];
  /** visits by how long ago the reader was last here: new, same, next, week, month, longer. Empty until measured. */ readers: Count[];
};
export type LiveVisitor = { id: string; city: string | null; cc: string | null; lat: number | null; lng: number | null; tz: string | null; source: string; kind: string; device: string; trail: { path: string; at: number }[] };
export type Reading = { n: number; scroll: number | null; /** share of views that got at least 75% down the page */ most: number | null; seconds: number | null };
export type Group = Reading & { name: string; pages: number; visits: number };
export type Insights = {
  /** `lcp`: three in four views drew their largest thing within this many ms, out of `timed` measured views. */
  pages: (Reading & { name: string; lcp: number | null; timed: number })[]; speed: { lcp: number | null; timed: number | null };
  /** by how old an article was when it was read */ ages: Group[]; /** quick repeated taps, and taps that did nothing */ stuck: { name: string; rage: number; dead: number; views: number }[];
  authors: Group[]; sections: Group[]; missing: { name: string; n: number; at: number; source: string | null }[];
};
export type Games = { name: string; visits: number; players: number; starts: number; ends: number; shares: number; replays: number; repeaters: number }[];
export type Goal = { id: string; name: string; kind: "event" | "page"; target: string };
export type GoalResult = Goal & { visits: number; reached: number; sources: (Count & { visits: number })[] };
export type Alert = { id: string; at: number; kind: string; title: string; detail: string };
/** A link made for one post. `id` is its utm_campaign, `place` its utm_source. */
export type Post = { id: string; page: string; place: string; note: string | null; created: number };
export type PostResult = Post & { link: string; visits: number; starts: number; seconds: number | null; most: number | null };
/** An AI assistant that may read the figures. */
export type Connection = { id: string; name: string; host: string; created: number; used: number | null };
export type Share = { id: string; name: string; created: number };
export type Shared = { site: string; name: string; report: Report };
type Seen = { n: number; /** percent of readers who got to each percent of the page, 0 to 100 */ reach: number[]; taps: [number, number][]; rage: [number, number][]; dead: [number, number][]; seconds: number | null };
/** In `before` and `after`, a null name means the visit began or ended here. */
export type PageDetail = { name: string; url: string; title: string | null; views: number; visits: number; phone: Seen; wide: Seen; before: { name: string | null; n: number }[]; /** before and after come from this many of the latest views, on a busy site */ latest?: number; after: { name: string | null; n: number }[]; out: { name: string; n: number }[] };
export type Note = { id: string; day: string; text: string };
/** Visits that look automated and are left out of every other number. `kinds`: auto, network, still. */
export type Bots = { visits: number; people: number; kinds: Count[]; networks: Count[]; pages: Count[]; countries: Count[]; sources: Count[] };
/** A story's first 24 hours. `usual`: the median of other stories at this age, missing until there are enough. Curves are views by the end of each hour, from 0. */
export type Story = { name: string; title: string | null; start: number; /** hours, at most 24 */ age: number; views: number; usual: number | null; curve: number[]; usualCurve: number[] | null; source: string | null; kind: string | null; most: number | null; seconds: number | null };
export type Word = { name: string; clicks: number; shown: number; position: number | null };
export type SearchWords = { state: "setup" | "connect" | "reconnect" | "refused" | "no_site" } | { state: "ready"; from: string; to: string; total: Word; before: Word; words: Word[]; pages: Word[]; discover: number; news: number };
/** Who is signed in and what they may see. The owner has no email here. */
export type Me = { owner: boolean; email?: string; verified?: boolean; provider?: string; sites: { id: string; name: string }[] };
export type Member = { id: string; email: string; verified: number; provider: string; created: number; origin: string | null };
/** `done`: the days imported so far. `found`: the property that measured each address. */
export type ImportState = { done?: { from: string; to: string } } & ({ state: "setup" | "connect" | "reconnect" | "refused" } | { state: "ready" | "nothing"; found: { site: string; host: string; property: string; name: string; visits: number }[]; months: string[] });

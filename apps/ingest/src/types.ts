// The dashboard API. Shared with apps/dashboard, so keep it free of Workers types.
export type Count = { name: string; kind?: string | null; n: number };
export type Totals = { visits: number; views: number; /** visits with one page and nothing else */ bounces: number; events: number; seconds: number | null };
export type Report = {
  from: number; to: number; step: number; unit: "hour" | "day" | "month"; totals: Totals; previous: Totals; /** the same days a year earlier, once there is a year of history */ lastYear: Totals | null;
  series: { t: number; visits: number; views: number }[];
  /** Visits per web address: one entry unless other sites are reported inside this one. */ sites: Count[];
  sources: Count[]; campaigns: Count[]; pages: (Count & { visits: number; /** as the page calls itself; missing in the 12-month view */ title?: string | null })[]; entries: Count[]; exits: Count[]; events: Count[]; countries: Count[]; devices: Count[]; browsers: Count[];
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
export type Share = { id: string; name: string; created: number };
export type Shared = { site: string; name: string; report: Report };
type Seen = { n: number; /** percent of readers who got to each percent of the page, 0 to 100 */ reach: number[]; taps: [number, number][]; rage: [number, number][]; dead: [number, number][]; seconds: number | null };
/** In `before` and `after`, a null name means the visit began or ended here. */
export type PageDetail = { name: string; url: string; title: string | null; views: number; visits: number; phone: Seen; wide: Seen; before: { name: string | null; n: number }[]; after: { name: string | null; n: number }[]; out: { name: string; n: number }[] };
export type Note = { id: string; day: string; text: string };

// The dashboard API. Shared with apps/dashboard, so keep it free of Workers types.
export type Count = { name: string; kind?: string | null; n: number };
export type Totals = { visits: number; views: number; events: number; seconds: number | null };
export type Report = {
  from: number; to: number; step: number; totals: Totals; previous: Totals;
  series: { t: number; visits: number; views: number }[];
  /** Visits per web address: one entry unless other sites are reported inside this one. */ sites: Count[];
  sources: Count[]; campaigns: Count[]; pages: (Count & { visits: number })[]; entries: Count[]; events: Count[]; countries: Count[]; devices: Count[]; browsers: Count[];
};
export type LiveVisitor = { id: string; city: string | null; cc: string | null; lat: number | null; lng: number | null; tz: string | null; source: string; kind: string; device: string; trail: { path: string; at: number }[] };

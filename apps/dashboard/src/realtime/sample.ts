// SAMPLE DATA. Nothing here comes from the pipeline. The Realtime view only depends on the
// Visitor type, so replacing useSampleVisitors() with an API-backed hook makes it live.
import { useEffect, useState } from "react";

export type SourceKind = "ai" | "search" | "social" | "referral" | "direct";
export type Visitor = {
  id: string; // random per session: never derived from the device or person
  city: string; cc: string; lat: number; lng: number; tz: string;
  source: string; kind: SourceKind; device: "desktop" | "mobile";
  trail: { path: string; at: number }[]; // oldest first; the last entry is the current page
};
export const WINDOW_MS = 10 * 60_000;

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
const SOURCES: [string, SourceKind][] = [["Google", "search"], ["Direct", "direct"], ["ChatGPT", "ai"], ["X", "social"], ["Google", "search"], ["Perplexity", "ai"], ["Bing", "search"], ["Reddit", "social"], ["Direct", "direct"], ["newsnow.co.uk", "referral"], ["DuckDuckGo", "search"], ["Claude", "ai"]];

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
export const lastSeen = (v: Visitor) => v.trail[v.trail.length - 1]!.at;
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

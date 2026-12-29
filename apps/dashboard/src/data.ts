import { useCallback, useEffect, useRef, useState } from "react";
import type { Alert, Bots, Games, Goal, GoalResult, Group, ImportState, Insights, LiveVisitor, Me, Member, Note, PageDetail, Connection, PostResult, Report, SearchWords, Share, Shared, Story, Word } from "../../ingest/src/types";
import { isLive, type Period } from "./Period";
import { sampleData, sampleReport, useSampleVisitors } from "./sample";
export type { Alert, Bots, Games, Goal, GoalResult, Group, ImportState, Insights, LiveVisitor, Me, Member, Note, PageDetail, Connection, PostResult, Report, SearchWords, Share, Shared, Story, Word };
export type Site = { id: string; name: string };
/** `vite build --mode sample` makes a build that never calls the API. */
export const SAMPLE = import.meta.env.MODE === "sample";
export class ApiError extends Error { constructor(public code: string) { super(code); } }

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch("/api/" + path, init); } catch { throw new ApiError("offline"); }
  const body = await res.json().catch(() => ({ error: "server" })) as T & { error?: string };
  if (!res.ok) throw new ApiError(body.error ?? "server");
  return body;
}
export const getMe = (): Promise<Me> => SAMPLE ? Promise.resolve({ owner: true, sites: [{ id: "sample", name: "The Sportzine" }] }) : api("me");

export const minutesEast = () => -new Date().getTimezoneOffset();
/** Everything except the main report and the live map: loaded once per view, and again after a change. */
export function useApi<T>(path: string, onError?: (code: string) => void) {
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({ path: "" }), [again, setAgain] = useState(0);
  useEffect(() => {
    let on = true;
    (SAMPLE ? Promise.resolve(sampleData(path) as T) : api<T>(path, again ? { cache: "reload" } : undefined)).then(data => { if (on) set({ path, data }); }, (e: ApiError) => { if (on) { set({ path, error: e.code }); onError?.(e.code); } });
    return () => { on = false; };
  }, [path, again]);
  const mine = state.path === path;
  return { data: mine ? state.data : undefined, error: mine ? state.error : undefined, reload: useCallback(() => setAgain(n => n + 1), []) };
}
export const query = (site: string, period: Period, more = "") => `site=${encodeURIComponent(site)}&period=${period}&offset=${minutesEast()}${more}`;

export function useReport(site: string, period: Period, onError: (code: string) => void) {
  const [state, set] = useState<{ key: string; report?: Report; error?: string }>({ key: "" }), [again, setAgain] = useState(0);
  const key = site + period;
  useEffect(() => {
    let live = true;
    const load = (fresh = false) => (SAMPLE ? Promise.resolve(sampleReport(period)) : api<Report>("report?" + query(site, period), fresh ? { cache: "reload" } : undefined))
      .then(report => { if (live) set({ key, report }); }, (e: ApiError) => { if (live) { set(old => old.key === key && old.report ? old : { key, error: e.code }); onError(e.code); } });
    // Longer periods hardly move in two minutes, and each load reads the whole period.
    void load(again > 0); const t = setInterval(() => { if (!document.hidden) void load(); }, isLive(period) ? 120_000 : 900_000);
    return () => { live = false; clearInterval(t); };
  }, [key, again]);
  return { report: state.key === key ? state.report : undefined, stale: state.report, error: state.key === key ? state.error : undefined, retry: useCallback(() => setAgain(n => n + 1), []) };
}

function useApiVisitors(site: string, onArrive: (v: LiveVisitor) => void, onError?: (code: string) => void) {
  const [visitors, set] = useState<LiveVisitor[]>(), known = useRef<Set<string> | null>(null);
  useEffect(() => {
    let on = true; known.current = null;
    const load = () => { if (document.hidden) return; api<LiveVisitor[]>("live?site=" + encodeURIComponent(site)).then(list => {
      if (!on) return; const before = known.current; known.current = new Set(list.map(v => v.id));
      set(list); if (before) { const fresh = list.find(v => !before.has(v.id)); if (fresh) onArrive(fresh); }
    }, (e: ApiError) => { if (on) onError?.(e.code); }); };
    load(); const t = setInterval(load, 10_000); document.addEventListener("visibilitychange", load);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [site, onArrive]);
  return visitors;
}
// SAMPLE is fixed at build time, so each build always calls the same hook.
export const useVisitors: typeof useApiVisitors = SAMPLE ? (_site, onArrive) => useSampleVisitors(onArrive) : useApiVisitors;

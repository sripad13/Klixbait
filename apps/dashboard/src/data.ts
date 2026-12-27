import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveVisitor, Report } from "../../ingest/src/types";
import { sampleReport, useSampleVisitors } from "./sample";
export type { LiveVisitor, Report };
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
export const getSites = (): Promise<Site[]> => SAMPLE ? Promise.resolve([{ id: "sample", name: "The Sportzine" }]) : api("sites");

export function useReport(site: string, days: number, onError: (code: string) => void) {
  const [state, set] = useState<{ key: string; report?: Report; error?: string }>({ key: "" }), [again, setAgain] = useState(0);
  const key = site + days;
  useEffect(() => {
    let live = true; const offset = -new Date().getTimezoneOffset();
    const load = () => (SAMPLE ? Promise.resolve(sampleReport(days)) : api<Report>(`report?site=${encodeURIComponent(site)}&days=${days}&offset=${offset}`))
      .then(report => { if (live) set({ key, report }); }, (e: ApiError) => { if (live) { set(old => old.key === key && old.report ? old : { key, error: e.code }); onError(e.code); } });
    void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 120_000);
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

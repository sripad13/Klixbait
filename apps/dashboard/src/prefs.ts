import { useEffect, useState } from "react";
// Small per-browser choices. Storage can be missing or blocked, so everything has a default.
export function remember(key: string, value: string) { try { localStorage.setItem("kliqbaits." + key, value); } catch { /* not remembered */ } }
export function recall(key: string): string | null { try { return localStorage.getItem("kliqbaits." + key); } catch { return null; } }

// Dark is the brand; light is there for people who choose it.
const isDark = () => { const t = recall("theme"); return t ? t === "dark" : true; };
const listeners = new Set<() => void>();
const apply = () => { document.documentElement.dataset.theme = isDark() ? "dark" : "light"; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#06060b"); listeners.forEach(f => f()); };
apply();
export function useDark(): [boolean, () => void] {
  const [dark, set] = useState(isDark);
  useEffect(() => { const f = () => set(isDark()); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return [dark, () => { remember("theme", isDark() ? "light" : "dark"); apply(); }];
}

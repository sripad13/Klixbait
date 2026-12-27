// Page names are a path ("/football/story/"), or address + path for a site shown inside another.
const split = (name: string) => { const i = name.indexOf("/"); return { host: name.slice(0, i), folder: name.slice(i + 1).split("/")[0] ?? "" }; };
const LITTLE = new Set(["the", "of", "a", "and", "to", "in", "with"]), SMALL = new Set(["ipl", "f1", "ucl", "pl", "ai", "fpl"]);
const title = (s: string) => s.split("-").map((w, i) => SMALL.has(w) ? w.toUpperCase() : i ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
export type Category = { key: string; label: string; n: number };

/** The first folder of an address, when at least two pages share it; plus one per extra address. Busiest first. */
export function categories(pages: { name: string; n: number }[]): Category[] {
  const found = new Map<string, Category & { pages: number }>();
  const add = (key: string, label: string, n: number) => { const c = found.get(key); if (c) { c.n += n; c.pages++; } else found.set(key, { key, label, n, pages: 1 }); };
  for (const p of pages) {
    const { host, folder } = split(p.name);
    if (host) add(host + "/", host, p.n);
    if (folder) add(`${host}/${folder}/`, title(decode(folder)), p.n);
  }
  return [...found.values()].filter(c => c.pages > 1).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, 12).map(({ key, label, n }) => ({ key, label, n }));
}
export const inCategory = (name: string, key?: string) => !key || (name + "/").startsWith(key);
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Every word must appear; "ipl room" finds /ipl-auction/room-x4zbf. */
export const matches = (name: string, query: string) => { const n = decode(name).toLowerCase(); return query.toLowerCase().split(/\s+/).every(w => n.includes(w)); };
/** "games.thesportzine.com/solo-run/" is "Solo Run". */
export const gameName = (name: string) => { const { host, folder } = split(name); return folder ? decode(folder).split("-").map((w, i) => i && LITTLE.has(w) ? w : title(w)).join(" ") : host || name; };

/** What people call a page: its own title without the site's name, or its address in words. */
export function pageLabel(name: string, pageTitle?: string | null): string {
  const own = pageTitle?.split(/\s+[|\u2013\u2014]\s+/)[0]?.trim(); if (own) return own;
  const i = name.indexOf("/"), host = name.slice(0, i), last = name.slice(i).split("/").filter(Boolean).pop();
  return last ? title(decode(last).replace(/-\d{3,}$/, "")) : host || "Home page";
}

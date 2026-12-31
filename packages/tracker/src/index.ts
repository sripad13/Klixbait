/** Klixbait browser tracker — privacy-first baseline. */
import { region } from "./region";
export type KlixbaitOptions = { site: string; endpoint: string; debug?: boolean };
/** What one page view was like, sent when it ends. It carries no session id. */
type Leave = { v: 1; id: string; site: string; url: string; path: string; scroll: number; seconds: number; lcp?: number; taps: [number, number][]; rage: [number, number][]; dead: [number, number][]; next?: string; post?: string };
const MAX_TAPS = 40, MAX_STUCK = 10;
type EventPayload = { v: 1; id: string; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean>; by?: "input" | "stay" | "quiet" | "auto"; back?: number; post?: string };
const SESSION_KEY = "__klixbait_session";
const LIFE_KEY = "__klixbait_life", LAST_KEY = "__klixbait_last", STAY_MS = 5000;
const SESSION_TTL = 30 * 60 * 1000;
// Only campaign parameters survive; every other query value may hold personal data.
const KEPT_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
/** Origin + path (+ campaign params), no hash, capped to the server's limit. */
/** From `data-known`: the only words that may be sent from an address. For apps whose addresses hold names or keys. */
let known: Set<string> | undefined;
const place = (path: string) => known ? path.split("/").map(p => !p || known!.has(p) ? p : "*").join("/") : path;
function cleanUrl(raw: string, keepParams: boolean): string | undefined {
  try {
    const u = new URL(raw); const out = new URL(u.origin + (u.origin === location.origin ? place(u.pathname) : u.pathname));
    if (keepParams) for (const key of KEPT_PARAMS) { const v = u.searchParams.get(key); if (v) out.searchParams.set(key, v.slice(0, 120)); }
    const s = out.toString(); return s.length <= 2048 ? s : undefined;
  } catch { return undefined; }
}
/** The tag of a link made in Kliqbaits. It names the post, not the reader, and is forgotten with the page. */
const post = (() => { try { return /^kb-[a-z0-9]{6}$/.exec(new URLSearchParams(location.search).get("utm_campaign") ?? "")?.[0]; } catch { return undefined; } })();
let fresh = false;
function getSession(): string {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { id: string; last: number };
      if (Date.now() - saved.last < SESSION_TTL) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: saved.id, last: Date.now() }));
        return saved.id;
      }
    }
    const id = createId(); fresh = true; sessionStorage.removeItem(LIFE_KEY);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id, last: Date.now() }));
    return id;
  } catch { return createId(); }
}
/**
 * Days since this browser's last visit, -1 for the first. It keeps one date and nothing else: no id, nothing that tells two readers apart.
 * Even a date on someone's device needs their consent in Europe, and a "don't track me" setting is an answer: neither is asked or stored.
 */
function daysAway(): number | undefined {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1" || /^(Europe|Atlantic|Arctic)\/|Nicosia|Famagusta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) return undefined;
    const now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10), last = localStorage.getItem(LAST_KEY); localStorage.setItem(LAST_KEY, today);
    const days = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000) : -1; return Number.isNaN(days) ? -1 : Math.min(3650, Math.max(last ? 0 : -1, days));
  } catch { return undefined; }
}
function safeProperties(input?: Record<string, unknown>): Record<string, string | number | boolean> | undefined {
  if (!input) return undefined;
  const output: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input).slice(0, 20)) {
    if (/password|email|phone|token|secret|message|comment|content|value/i.test(key)) continue;
    const safeKey = key.slice(0, 40);
    if (typeof value === "string") output[safeKey] = value.slice(0, 120);
    else if (typeof value === "number" && Number.isFinite(value)) output[safeKey] = value;
    else if (typeof value === "boolean") output[safeKey] = value;
  }
  return Object.keys(output).length ? output : undefined;
}
/** The byline from the page's schema.org data, which most news themes write for search engines. */
function byline(): string | undefined {
  type Node = { "@id"?: string; name?: unknown; author?: unknown; "@graph"?: Node[] };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try {
    const top = JSON.parse(s.textContent || "") as Node | Node[], nodes = Array.isArray(top) ? top : top["@graph"] ?? [top];
    const by = nodes.map(n => n?.author).find(Boolean), one = (Array.isArray(by) ? by[0] : by) as Node | string | undefined;
    const name = typeof one === "string" ? one : one?.name ?? nodes.find(n => n["@id"] && n["@id"] === one?.["@id"])?.name;
    if (typeof name === "string" && name) return name.trim().slice(0, 80);
  } catch { /* not valid JSON */ }
  return undefined;
}
/** Byline and section, as the page declares them for search engines. Nothing is read from the visible text. */
function pageInfo(): Record<string, string | boolean> | undefined {
  const meta = (q: string) => document.querySelector(q)?.getAttribute("content")?.trim().slice(0, 80);
  const out: Record<string, string | boolean> = {}, author = meta('meta[name="author"]') || byline(), section = meta('meta[property="article:section"]');
  if (author) out.author = author; if (section) out.section = section;
  const published = document.querySelector('meta[property="article:published_time"]')?.getAttribute("content")?.slice(0, 10);
  if (published && /^\d{4}-\d\d-\d\d$/.test(published)) out.published = published;
  if (gone()) out.missing = true;
  return Object.keys(out).length ? out : undefined;
}
/** Titles are left out for masked addresses, and for search results, whose title repeats what someone typed. */
const titled = () => place(location.pathname) === location.pathname && !/[?&](q|s|query|search)=/i.test(location.search);
/** True on a "page not found" page. data-found on the script is for sites that serve real pages through theirs. */
let found = false;
function gone(): boolean {
  const nav = performance.getEntriesByType?.("navigation")[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
  return !found && (nav?.responseStatus === 404 || !!document.body?.classList.contains("error404"));
}
export class Klixbait {
  private view?: Leave; private sent = ""; private shownAt = 0; private shown = 0; private playing = false; private near: { t: number; x: number; y: number }[] = []; private lcp?: number;
  /** 0: nothing yet, 1: looked at for five seconds, 2: touched. Kept for the visit. `unsure`: events sent before that was known. */
  private life = 0; private unsure: string[] = []; private lifeTimer?: number; private back?: number;
  private readonly site: string; private readonly endpoint: string; private readonly debug: boolean;
  private readonly session: string; private queue: EventPayload[] = []; private flushTimer?: number; private lastUrl = "";
  constructor(options: KlixbaitOptions) {
    if (!options.site || !options.endpoint) throw new Error("Klixbait requires site and endpoint.");
    this.site = options.site; this.endpoint = options.endpoint; this.debug = Boolean(options.debug); this.session = getSession();
    this.watchLife(); this.trackPage(); this.watchNavigation(); this.watchReading();
  }
  /** Tells people from programs, by whether anyone touches or looks at the page. What they touch or type is not read here. */
  private watchLife(): void {
    try { this.life = Number(sessionStorage.getItem(LIFE_KEY)) || 0; } catch { /* asked again on every page */ }
    if (fresh) this.back = daysAway(); fresh = false;
    const raise = (to: number) => {
      if (to <= this.life) return; this.life = to; try { sessionStorage.setItem(LIFE_KEY, String(to)); } catch { /* fine */ }
      if (this.lifeTimer === undefined) this.lifeTimer = window.setTimeout(() => this.sayAlive(), 1000);
    };
    const touched = (e: Event) => { if (e.isTrusted) { raise(2); for (const t of signs) removeEventListener(t, touched, true); } }, signs = ["pointerdown", "pointermove", "touchstart", "wheel", "keydown"];
    if (this.life < 2) for (const t of signs) addEventListener(t, touched, { capture: true, passive: true });
    let looked = 0; const tick = window.setInterval(() => { if (this.life) return clearInterval(tick); if (!document.hidden && (looked += 1000) >= STAY_MS) raise(1); }, 1000);
  }
  private sayAlive(): void {
    if (this.lifeTimer !== undefined) clearTimeout(this.lifeTimer); this.lifeTimer = undefined;
    if (!this.life || !this.unsure.length) return;
    this.post(JSON.stringify({ alive: { site: this.site, ids: this.unsure.slice(-20), input: this.life === 2 } })); if (this.life === 2) this.unsure = [];
  }
  /** For small notes that may go out while the page closes. */
  private post(body: string): void {
    try { if (navigator.sendBeacon?.(this.endpoint, new Blob([body], { type: "text/plain" }))) return; } catch { /* fall back to fetch */ }
    fetch(this.endpoint, { method: "POST", body, keepalive: true, headers: { "content-type": "text/plain" }, credentials: "omit" }).catch(() => {});
  }
  track(name: string, properties?: Record<string, unknown>): void {
    const url = cleanUrl(location.href, false);
    // A game's own taps would drown out the rest of the page.
    if (name === "game_start") this.playing = true; else if (name === "game_end") this.playing = false;
    if (!name || name.length > 80 || !url || location.pathname.length > 1024) return;
    this.enqueue({ v: 1, id: createId(), site: this.site, type: "custom", name, session: this.session, ts: Date.now(), url, path: place(location.pathname), properties: safeProperties(properties), post });
  }
  page(): void { this.trackPage(); }
  private trackPage(): void {
    const url = cleanUrl(location.href, true);
    const at = location.pathname + "?" + (url?.split("?")[1] ?? "");
    if (!url || at === this.lastUrl || location.pathname.length > 1024) return;
    const first = !this.view; if (!first) { this.leave(); this.lcp = undefined; } this.lastUrl = at; this.playing = false;
    this.view = { v: 1, id: createId(), site: this.site, url: url.split("?")[0]!, path: place(location.pathname), scroll: 0, seconds: 0, taps: [], rage: [], dead: [], post: first ? post : undefined }; this.near = [];
    this.sent = ""; this.shown = 0; this.shownAt = document.hidden ? 0 : Date.now(); setTimeout(() => this.depth(), 100);
    this.enqueue({ v: 1, id: createId(), site: this.site, type: "pageview", name: "pageview", session: this.session, ts: Date.now(), url, path: place(location.pathname), referrer: document.referrer ? cleanUrl(document.referrer, false) : undefined, title: titled() ? document.title.slice(0, 200) : undefined, properties: first ? pageInfo() : undefined, back: this.back }); this.back = undefined;
  }
  private watchNavigation(): void {
    const onNavigation = () => this.trackPage();
    window.addEventListener("popstate", onNavigation); window.addEventListener("hashchange", onNavigation);
    const push = history.pushState.bind(history); const replace = history.replaceState.bind(history);
    history.pushState = ((...args: Parameters<History["pushState"]>) => { push(...args); onNavigation(); }) as History["pushState"];
    history.replaceState = ((...args: Parameters<History["replaceState"]>) => { replace(...args); onNavigation(); }) as History["replaceState"];
    window.addEventListener("pagehide", () => { this.sayAlive(); this.leave(); void this.flush(true); });
  }
  private depth(): void {
    // The address can change a moment after the next story comes into view.
    if (!this.view || this.view.path !== location.pathname) return;
    const { top, height } = region();
    this.view.scroll = Math.max(this.view.scroll, Math.min(100, Math.round((scrollY + innerHeight - top) / height * 100)));
  }
  private watchReading(): void {
    // A timer, not an animation frame: browsers pause those in windows that are covered.
    let waiting = false;
    addEventListener("scroll", () => { if (!waiting) { waiting = true; setTimeout(() => { waiting = false; this.depth(); }, 100); } }, { passive: true });
    // Phones often close a page without "pagehide", so hiding it counts as leaving; coming back updates the same row.
    document.addEventListener("visibilitychange", () => { if (document.hidden) { this.sayAlive(); this.leave(); void this.flush(true); } else this.shownAt = Date.now(); });
    addEventListener("click", e => {
      const at = e.target as Element | null, link = at?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!this.view || !e.isTrusted) return;
      if (link && /^https?:$/.test(link.protocol) && link.host !== location.host) this.view.next = cleanUrl(link.href, false);
      if (this.playing || at?.closest?.("canvas, [data-kb-ignore]")) return;
      const { top, height } = region(), y = Math.round((e.pageY - top) / height * 10000);
      if (y < 0 || y > 10000) return;
      const spot: [number, number] = [Math.round(e.clientX - document.documentElement.clientWidth / 2), y];
      if (this.view.taps.length < MAX_TAPS) this.view.taps.push(spot);
      this.stuck(this.view, spot, e, at, link);
    }, { capture: true, passive: true });
    try { new PerformanceObserver(list => { const last = list.getEntries().pop(); if (last && last.startTime <= 600_000) this.lcp = Math.round(last.startTime); }).observe({ type: "largest-contentful-paint", buffered: true }); } catch { /* not measured here */ }
  }
  /** Notices impatience: three quick taps on one spot, or a tap on something that looks like a button and changes nothing. */
  private stuck(view: Leave, spot: [number, number], e: MouseEvent, at: Element | null, link: HTMLAnchorElement | null): void {
    // Typing fields, and players and controls that are meant to be pressed again and again, say nothing here.
    if (!at?.closest || at.closest("input, select, textarea, label, video, audio, summary, [contenteditable]")) return;
    const now = Date.now(); this.near = [...this.near.filter(p => now - p.t < 1000 && Math.hypot(p.x - e.clientX, p.y - e.clientY) < 30), { t: now, x: e.clientX, y: e.clientY }];
    if (this.near.length === 3 && view.rage.length < MAX_STUCK) view.rage.push(spot);
    const leads = link && link.getAttribute("href") !== "#" && !/^javascript:/i.test(link.getAttribute("href") ?? "");
    if (leads || view.dead.length >= MAX_STUCK || !(link || at.closest("button, [role=button], [onclick]") || getComputedStyle(at).cursor === "pointer")) return;
    let answered = false; const yes = () => { answered = true; }, watch = new MutationObserver(yes), sound = ["scroll", "focusin", "play", "blur", "pagehide", "visibilitychange"], address = location.href;
    watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); for (const s of sound) addEventListener(s, yes, true);
    setTimeout(() => { watch.disconnect(); for (const s of sound) removeEventListener(s, yes, true); if (!answered && address === location.href && view.dead.length < MAX_STUCK) view.dead.push(spot); }, 800);
  }
  /** Reports the current page view as it stands. Safe to call twice: the server keeps one row per view. */
  private leave(): void {
    const v = this.view; if (!v || !this.life || navigator.webdriver) return;
    if (this.shownAt) { this.shown += Date.now() - this.shownAt; this.shownAt = document.hidden ? 0 : Date.now(); }
    v.seconds = Math.min(3600, Math.round(this.shown / 1000)); if (this.lcp !== undefined) v.lcp = this.lcp;
    const body = JSON.stringify({ leave: v }); if (body === this.sent || !v.seconds) return; this.sent = body;
    this.post(body);
  }
  private enqueue(event: EventPayload): void {
    this.queue.push(event);
    if (this.queue.length >= 10) void this.flush();
    else if (this.flushTimer === undefined) this.flushTimer = window.setTimeout(() => { void this.flush(); }, 1500);
    if (this.debug) console.debug("[Klixbait]", event.type, event.name);
  }
  private async flush(useBeacon = false): Promise<void> {
    if (this.flushTimer !== undefined) window.clearTimeout(this.flushTimer); this.flushTimer = undefined;
    if (!this.queue.length) return;
    const batch = this.queue.splice(0, 20), by = navigator.webdriver ? "auto" : (["quiet", "stay", "input"] as const)[this.life]!;
    for (const e of batch) { e.by = by; if (this.life < 2 && !this.unsure.includes(e.id)) this.unsure.push(e.id); }
    const body = JSON.stringify({ events: batch });
    // text/plain needs no CORS preflight, so the beacon still goes out while the page unloads.
    if (useBeacon && navigator.sendBeacon) {
      try { if (navigator.sendBeacon(this.endpoint, new Blob([body], { type: "text/plain" }))) return; } catch { /* fall back to fetch */ }
    }
    try {
      const response = await fetch(this.endpoint, { method: "POST", body, keepalive: true, headers: { "content-type": "text/plain" }, mode: "cors", credentials: "omit" });
      // A 4xx other than 408/429 will fail the same way again: drop the batch instead of blocking the queue.
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)) {
        if (!response.ok && this.debug) console.warn("[Klixbait] batch rejected", response.status);
        return;
      }
      throw new Error("Collection request failed: " + response.status);
    } catch (error) {
      this.queue = [...batch, ...this.queue].slice(-100);
      if (this.debug) console.warn("[Klixbait] delivery failed", error);
    }
  }
}
declare global { interface Window { Klixbait?: typeof Klixbait; klixbait?: Klixbait } }
if (typeof window !== "undefined") {
  const script = document.currentScript as HTMLScriptElement | null;
  const endpoint = script?.dataset.endpoint || (script?.src && new URL("/v1/collect", script.src).href);
  found = script?.dataset.found !== undefined;
  if (script?.dataset.known !== undefined) known = new Set(script.dataset.known.split(" "));
  // The dashboard shows a page with its heatmap on top. That copy must not count as a visit.
  // The frame's name lasts when the page inside it moves on by itself.
  if ((location.hash === "#kb-map" || window.name === "kb-map") && window.parent !== window && script?.src) {
    const s = document.createElement("script"); s.src = new URL("/heat.js", script.src).href; document.head.append(s);
  } else if (script?.dataset.site && endpoint) {
    const options = { site: script.dataset.site, endpoint, debug: script.dataset.debug === "true" };
    const start = () => { window.Klixbait = Klixbait; window.klixbait = new Klixbait(options); };
    // Chrome can open a page out of sight, just in case. It counts once someone really goes there.
    if ((document as Document & { prerendering?: boolean }).prerendering) document.addEventListener("prerenderingchange", start, { once: true }); else start();
  }
}

/** Klixbait browser tracker — privacy-first baseline. */
export type KlixbaitOptions = { site: string; endpoint: string; debug?: boolean };
type EventPayload = { v: 1; site: string; type: "pageview" | "custom"; name: string; session: string; ts: number; url: string; path: string; referrer?: string; title?: string; properties?: Record<string, string | number | boolean> };
const SESSION_KEY = "__klixbait_session";
const SESSION_TTL = 30 * 60 * 1000;
function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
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
    const id = createId();
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id, last: Date.now() }));
    return id;
  } catch { return createId(); }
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
export class Klixbait {
  private readonly site: string; private readonly endpoint: string; private readonly debug: boolean;
  private readonly session: string; private queue: EventPayload[] = []; private flushTimer?: number; private lastUrl = "";
  constructor(options: KlixbaitOptions) {
    if (!options.site || !options.endpoint) throw new Error("Klixbait requires site and endpoint.");
    this.site = options.site; this.endpoint = options.endpoint; this.debug = Boolean(options.debug); this.session = getSession();
    this.trackPage(); this.watchNavigation();
  }
  track(name: string, properties?: Record<string, unknown>): void {
    if (!name || name.length > 80) return;
    this.enqueue({ v: 1, site: this.site, type: "custom", name, session: this.session, ts: Date.now(), url: location.href, path: location.pathname, properties: safeProperties(properties) });
  }
  page(): void { this.trackPage(); }
  private trackPage(): void {
    const url = location.href; if (url === this.lastUrl) return; this.lastUrl = url;
    this.enqueue({ v: 1, site: this.site, type: "pageview", name: "pageview", session: this.session, ts: Date.now(), url, path: location.pathname, referrer: document.referrer || undefined, title: document.title.slice(0, 200) });
  }
  private watchNavigation(): void {
    const onNavigation = () => this.trackPage();
    window.addEventListener("popstate", onNavigation); window.addEventListener("hashchange", onNavigation);
    const push = history.pushState.bind(history); const replace = history.replaceState.bind(history);
    history.pushState = ((...args: Parameters<History["pushState"]>) => { push(...args); onNavigation(); }) as History["pushState"];
    history.replaceState = ((...args: Parameters<History["replaceState"]>) => { replace(...args); onNavigation(); }) as History["replaceState"];
    window.addEventListener("pagehide", () => { void this.flush(true); });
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
    const batch = this.queue.splice(0, 20); const body = JSON.stringify({ events: batch });
    if (useBeacon && navigator.sendBeacon) {
      const sent = navigator.sendBeacon(this.endpoint, new Blob([body], { type: "application/json" }));
      if (sent) return;
    }
    try {
      const response = await fetch(this.endpoint, { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" }, mode: "cors", credentials: "omit" });
      if (!response.ok) throw new Error("Collection request failed: " + response.status);
    } catch (error) {
      this.queue = [...batch, ...this.queue].slice(-100);
      if (this.debug) console.warn("[Klixbait] delivery failed", error);
    }
  }
}
declare global { interface Window { Klixbait?: typeof Klixbait; klixbait?: Klixbait } }
if (typeof window !== "undefined") {
  const script = document.currentScript as HTMLScriptElement | null;
  if (script?.dataset.site && script.dataset.endpoint) {
    const instance = new Klixbait({ site: script.dataset.site, endpoint: script.dataset.endpoint, debug: script.dataset.debug === "true" });
    window.Klixbait = Klixbait; window.klixbait = instance;
  }
}

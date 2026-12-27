// Run with: pnpm --filter @klixbait/ingest test (Node 22.18+ runs TypeScript directly).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";

const ORIGIN = "https://work.falsewinger.com";
const event = (over: Record<string, unknown> = {}) => ({
  v: 1, id: "6f1c2d3e-aaaa-bbbb-cccc-1234567890ab", site: "site_abc123", type: "pageview", name: "pageview",
  session: "s1", ts: 1, url: ORIGIN + "/a?utm_source=x", path: "/a", ...over,
});

async function post(body: unknown, { origin = ORIGIN, type = "text/plain", ua = "Mozilla/5.0 (iPhone) AppleWebKit Version/18 Mobile Safari/604" } = {}) {
  const sent: unknown[] = [];
  const env = { SITES: { site_abc123: ORIGIN, site_part01: { origin: "https://games.example", part_of: "site_abc123" } }, EVENTS_QUEUE: { send: async (m: unknown) => { sent.push(m); } } };
  const res = await worker.fetch(new Request("https://ingest.test/v1/collect", {
    method: "POST", headers: { origin, "content-type": type, "user-agent": ua }, body: typeof body === "string" ? body : JSON.stringify(body),
  }), env as never);
  return { status: res.status, sent };
}

test("accepts a valid batch sent as text/plain and queues it once", async () => {
  const r = await post({ events: [event(), event({ id: "second-event-id" })] });
  assert.equal(r.status, 202);
  assert.equal(r.sent.length, 1);
  assert.equal((r.sent[0] as { events: unknown[] }).events.length, 2);
});

test("still accepts application/json", async () => {
  assert.equal((await post({ events: [event()] }, { type: "application/json" })).status, 202);
});

test("rejects events without a usable id", async () => {
  assert.equal((await post({ events: [event({ id: undefined })] })).status, 400);
  assert.equal((await post({ events: [event({ id: "short" })] })).status, 400);
});

test("rejects origins that are not allowed", async () => {
  assert.equal((await post({ events: [event()] }, { origin: "https://evil.example" })).status, 403);
});

test("rejects a page URL from another origin or a mismatched path", async () => {
  assert.equal((await post({ events: [event({ url: "https://evil.example/a" })] })).status, 400);
  assert.equal((await post({ events: [event({ path: "/b" })] })).status, 400);
});

test("rejects oversized fields, bad numbers and too many properties", async () => {
  assert.equal((await post({ events: [event({ url: ORIGIN + "/a?" + "x".repeat(2100) })] })).status, 400);
  assert.equal((await post({ events: [event({ properties: { n: Number.NaN } })] })).status, 400);
  const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => ["k" + i, 1]));
  assert.equal((await post({ events: [event({ properties: many })] })).status, 400);
});

test("rejects bad bodies and batch sizes", async () => {
  assert.equal((await post("{not json")).status, 400);
  assert.equal((await post({ events: [] })).status, 400);
  assert.equal((await post({ events: Array.from({ length: 21 }, () => event()) })).status, 400);
  assert.equal((await post({ events: [event()] }, { type: "application/x-www-form-urlencoded" })).status, 415);
});

test("rejects a site id that belongs to nobody or to another origin", async () => {
  assert.equal((await post({ events: [event({ site: "someone_else" })] })).status, 400);
  assert.equal((await post({ events: [event({ site: "toString" })] })).status, 400);
});

test("adds coarse context and ignores context sent by the browser", async () => {
  const r = await post({ events: [event({ country: "ZZ", source: "Fake", referrer: "https://chatgpt.com/" , url: ORIGIN + "/a" })] });
  const e = (r.sent[0] as { events: Record<string, unknown>[] }).events[0]!;
  assert.deepEqual([e.source, e.kind, e.device, e.browser, e.country], ["ChatGPT", "ai", "mobile", "Safari", undefined]);
  assert.equal("userAgent" in e, false);
});

test("bots are answered but not stored", async () => {
  const r = await post({ events: [event()] }, { ua: "Googlebot/2.1" });
  assert.equal(r.status, 202); assert.equal(r.sent.length, 0);
});

test("a part of a site sends events from its own origin only", async () => {
  const g = { site: "site_part01", url: "https://games.example/a" };
  assert.equal((await post({ events: [event(g)] }, { origin: "https://games.example" })).status, 202);
  assert.equal((await post({ events: [event({ site: "site_part01" })] })).status, 400);
});

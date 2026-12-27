import { region } from "./region";
/** Draws a heatmap over the page it is loaded in. Only the dashboard, as the parent window, can hand it data. */
export type HeatMessage = { kb: "map"; mode: "scroll" | "taps"; taps: [number, number][]; reach: number[] };
const home = new URL((document.currentScript as HTMLScriptElement).src).origin;
const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:2147483647;pointer-events:none";
let data: HeatMessage | undefined, waiting = false;
// Violet to amber: ordered by lightness too, so it reads without telling the colours apart.
const STOPS: [number, number, number][] = [[58, 49, 170], [112, 72, 232], [219, 66, 146], [255, 128, 66], [255, 214, 92]];
function colour(t: number): [number, number, number] {
  const p = Math.min(0.9999, Math.max(0, t)) * (STOPS.length - 1), i = Math.floor(p), f = p - i, a = STOPS[i]!, b = STOPS[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
const PALETTE = Array.from({ length: 256 }, (_, i) => colour(i / 255));
function draw() {
  waiting = false; const w = innerWidth, h = innerHeight; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.clearRect(0, 0, w, h); if (!data) return;
  const { top, height: all } = region(), from = top - scrollY;
  if (data.mode === "taps") {
    const R = 26, mid = document.documentElement.clientWidth / 2;
    // One tap stays visible, and many don't all saturate.
    const each = Math.max(0.12, Math.min(0.5, 4 / Math.sqrt(data.taps.length + 1)));
    for (const [dx, dy] of data.taps) {
      const y = dy / 10000 * all + from; if (y < -R || y > h + R) continue;
      const x = Math.min(w - 4, Math.max(4, mid + dx)), g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(0,0,0,${each})`); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
    }
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    for (let i = 3; i < d.length; i += 4) { const a = d[i]!; if (!a) continue; const c = PALETTE[a]!; d[i - 3] = c[0]; d[i - 2] = c[1]; d[i - 1] = c[2]; d[i] = Math.min(225, 60 + a * 1.6); }
    ctx.putImageData(img, 0, 0);
  } else {
    const reach = data.reach, at = (y: number) => { const p = Math.min(100, Math.max(0, (y - from) / all * 100)), i = Math.min(99, Math.floor(p)); return reach[i]! + (reach[i + 1]! - reach[i]!) * (p - i); };
    for (let y = Math.max(0, Math.round(from)); y < Math.min(h, from + all); y += 4) { const [r, g, b] = colour(at(y) / 100); ctx.fillStyle = `rgba(${r},${g},${b},.42)`; ctx.fillRect(0, y, w, 4); }
    ctx.font = "600 13px system-ui, sans-serif"; ctx.textBaseline = "middle";
    for (const mark of [90, 75, 50, 25, 10]) {
      const i = reach.findIndex(v => v < mark); if (i < 1) continue;
      const y = i / 100 * all + from; if (y < 0 || y > h) continue;
      const text = `${mark}% of readers got this far`, tw = ctx.measureText(text).width;
      ctx.fillStyle = "#14121f"; ctx.fillRect(0, y - 1, w, 2); ctx.fillRect(0, y - 13, tw + 20, 26); ctx.fillStyle = "#fff"; ctx.fillText(text, 10, y);
    }
  }
}
const soon = () => { if (!waiting) { waiting = true; requestAnimationFrame(draw); } };
addEventListener("message", e => { if (e.origin === home && e.source === parent && (e.data as HeatMessage)?.kb === "map") { data = e.data as HeatMessage; soon(); } });
// Scrolling the picture must not make the page do anything, such as load the next story or start over.
addEventListener("scroll", e => { e.stopImmediatePropagation(); soon(); }, { capture: true, passive: true }); addEventListener("resize", soon); new ResizeObserver(soon).observe(document.documentElement);
// It is a picture of the page: links in it lead nowhere.
for (const type of ["click", "submit"]) addEventListener(type, e => { e.preventDefault(); e.stopPropagation(); }, true);
document.documentElement.append(canvas); parent.postMessage({ kb: "ready", path: location.pathname }, home);

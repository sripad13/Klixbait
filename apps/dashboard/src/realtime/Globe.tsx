import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { geoArea, geoCentroid, geoCircle, geoDistance, geoGraticule10, geoNaturalEarth1, geoOrthographic, geoPath, type GeoProjection } from "d3-geo";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import dots from "../land-dots.json";
import type { LiveVisitor } from "../data";
export type Visitor = LiveVisitor & { place: string; lat: number; lng: number };

const topo = world as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
const LAND = feature(topo, topo.objects.land);
// No country borders on purpose: the map data draws disputed ones, such as in Jammu and Kashmir, wrongly for India.
// Label each country at the middle of its largest piece (so France is not pulled towards Guiana).
const LABELS = (feature(topo, topo.objects.countries) as FeatureCollection<Polygon | MultiPolygon, { name: string }>).features.map(f => {
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const [area, at] = parts.map(c => { const g = { type: "Polygon" as const, coordinates: c }; return [geoArea(g), geoCentroid(g)] as const; }).reduce((a, b) => b[0] > a[0] ? b : a);
  return { name: f.properties.name, size: Math.sqrt(area), at };
}).sort((a, b) => b.size - a.size);
const GRID = geoGraticule10();
const RAD = Math.PI / 180;
export const MIN_ZOOM = 1, MAX_ZOOM = 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (lng: number) => ((lng + 540) % 360 + 360) % 360 - 180;

type View = { lng: number; lat: number; zoom: number };
type Cluster = { key: string; lng: number; lat: number; visitors: Visitor[] };
export type GlobeHandle = { flyTo(to: Partial<View>): void; zoomBy(f: number): void; reset(): void };
const INK = {
  light: { sea: ["#ffffff", "#f3f3f0", "#e6e6e1"], flat: "#f1f1ed", grid: "rgba(6,6,11,.05)", land: "rgba(6,6,11,.05)", dot: "#14141c", night: "rgba(6,6,11,.06)", rim: "rgba(6,6,11,.16)", halo: "6,6,11,.07", text: "#14141c", around: "rgba(255,255,255,.9)" },
  dark: { sea: ["#12121a", "#0b0b12", "#07070c"], flat: "#0b0b12", grid: "rgba(255,255,255,.035)", land: "rgba(211,251,34,.05)", dot: "#d3fb22", night: "rgba(0,0,0,.3)", rim: "rgba(211,251,34,.22)", halo: "211,251,34,.09", text: "#f4f4ee", around: "rgba(6,6,11,.85)" },
};
/** Land as evenly spaced points. Each row of the file is: latitude, points in a full circle, then runs of (first, how many). */
const DOTS = (dots as number[][]).flatMap(([lat, n, ...runs]) => { const out: [number, number][] = [], half = lat! / 2 % 2 ? 0.5 : 0; for (let r = 0; r < runs.length; r += 2) for (let i = runs[r]!; i < runs[r]! + runs[r + 1]!; i++) out.push([-180 + (i + half) * 360 / n!, lat!]); return out; });
const HOME: View = { lng: 20, lat: 22, zoom: 1 }, HOME_FLAT: View = { lng: 10, lat: 8, zoom: 1 };

/** Point where the sun is overhead, accurate to about a degree. */
function subsolar(ms: number): [number, number] {
  const d = new Date(ms); const day = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86_400_000;
  const b = 2 * Math.PI * (day - 81) / 365;
  const eq = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); // minutes
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes() + eq;
  return [wrap(180 - minutes / 4), 23.44 * Math.sin(b)];
}

/** Groups by real distance, so groups change with zoom but never flicker while the globe turns. */
function cluster(visitors: Visitor[], radius: number): Cluster[] {
  const places = new Map<string, Visitor[]>();
  for (const v of visitors) { const k = v.place + v.cc; const p = places.get(k); if (p) p.push(v); else places.set(k, [v]); }
  const out: Cluster[] = [];
  for (const [key, vs] of [...places].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    const at: [number, number] = [vs[0]!.lng, vs[0]!.lat];
    const near = out.find(c => geoDistance([c.lng, c.lat], at) < radius);
    if (near) near.visitors = near.visitors.concat(vs); else out.push({ key, lng: at[0], lat: at[1], visitors: vs });
  }
  return out;
}

type Props = {
  visitors: Visitor[]; selected?: string; flat: boolean; daylight: boolean; dark: boolean; spin: boolean; now: number;
  lift: number; // px to move the map centre up, so an open card does not cover the chosen pin
  /** how many of the busiest places carry their name */ names?: number; home?: Partial<View>;
  onSelect(v: Visitor): void; onPlace(city: string): void; onZoom(z: number): void; onTouch(): void;
};
export const Globe = forwardRef<GlobeHandle, Props>(function Globe(props, ref) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const pins = useRef(new Map<string, HTMLButtonElement>());
  const view = useRef<View>({ ...HOME, ...props.home }), size = useRef({ w: 0, h: 0 });
  const lift = useRef(0);
  const flight = useRef<{ from: View; to: View; start: number } | null>(null);
  const dirty = useRef(true), latest = useRef(props), groups = useRef<Cluster[]>([]);
  const [grouping, setGrouping] = useState(0.17); // radians
  latest.current = props;

  const baseScale = () => { const { w, h } = size.current; return latest.current.flat ? Math.max(w / 5.6, h / 3.4) : Math.min(w, h) * 0.425; };
  const setZoom = (z: number) => {
    const next = clamp(z, MIN_ZOOM, MAX_ZOOM); view.current.zoom = next; dirty.current = true;
    latest.current.onZoom(next);
    const r = 42 / Math.max(1, baseScale() * next);
    setGrouping(old => Math.abs(r - old) / old > 0.12 ? r : old);
  };
  const flyTo = (to: Partial<View>) => {
    const from = { ...view.current }; const target = { ...from, ...to };
    target.lng = from.lng + wrap(target.lng - from.lng); target.lat = clamp(target.lat, -75, 75); target.zoom = clamp(target.zoom, MIN_ZOOM, MAX_ZOOM);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    flight.current = { from, to: target, start: performance.now() - (still ? 1e6 : 0) };
  };
  useImperativeHandle(ref, () => ({ flyTo, zoomBy: f => flyTo({ zoom: view.current.zoom * f }), reset: () => flyTo(latest.current.flat ? HOME_FLAT : HOME) }));

  const clusters = useMemo(() => cluster(props.visitors, grouping), [props.visitors, grouping]);
  groups.current = clusters;
  useEffect(() => { dirty.current = true; }, [clusters, props.selected, props.daylight, props.dark, props.now]);
  useEffect(() => { setZoom(view.current.zoom); if (props.flat && view.current.zoom < 1.3) view.current = { ...HOME_FLAT }; }, [props.flat]);

  useEffect(() => {
    const el = box.current!, cv = canvas.current!, ctx = cv.getContext("2d")!;
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      size.current = { w, h }; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); setZoom(view.current.zoom);
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();

    const draw = () => {
      const { w, h } = size.current, { lng, lat, zoom } = view.current, { flat, daylight, dark, selected } = latest.current, ink = INK[dark ? "dark" : "light"];
      if (!w || !h) return;
      const scale = baseScale() * zoom;
      const proj: GeoProjection = flat ? geoNaturalEarth1() : geoOrthographic().clipAngle(90);
      proj.scale(scale).translate([w / 2, h / 2 - lift.current]).rotate(flat ? [-lng, 0] : [-lng, -lat]).precision(0.4);
      if (flat) proj.translate([w / 2, h - 2 * lift.current - proj([lng, lat])![1]]);
      if (zoom > 1.2) proj.clipExtent([[-20, -20], [w + 20, h + 20]]);
      const path = geoPath(proj, ctx), cx = w / 2, cy = h / 2 - lift.current;
      ctx.clearRect(0, 0, w, h);
      const sphere = () => { ctx.beginPath(); if (flat) path({ type: "Sphere" }); else ctx.arc(cx, cy, scale, 0, 2 * Math.PI); };
      if (!flat) { // soft halo
        const g = ctx.createRadialGradient(cx, cy, scale * 0.97, cx, cy, scale * 1.16);
        g.addColorStop(0, `rgba(${ink.halo})`); g.addColorStop(1, `rgba(${ink.halo.replace(/[^,]+$/, "0")})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      }
      sphere();
      if (flat) ctx.fillStyle = ink.flat;
      else { const g = ctx.createRadialGradient(cx - scale * 0.35, cy - scale * 0.4, scale * 0.1, cx, cy, scale); g.addColorStop(0, ink.sea[0]!); g.addColorStop(0.7, ink.sea[1]!); g.addColorStop(1, ink.sea[2]!); ctx.fillStyle = g; }
      ctx.fill();
      ctx.beginPath(); path(GRID); ctx.strokeStyle = ink.grid; ctx.lineWidth = 0.7; ctx.stroke();
      ctx.beginPath(); path(LAND); ctx.fillStyle = ink.land; ctx.fill();
      // Points shrink and fade towards the edge, which is what makes the disc read as a ball.
      const middle: [number, number] = [lng, lat], base = scale * 0.0088 / Math.max(1, zoom ** 0.55), sizes = 5, near = Array.from({ length: sizes }, () => new Path2D());
      for (const at of DOTS) {
        const c = flat ? 1 : Math.cos(geoDistance(at, middle)); if (c < 0.04) continue;
        const q = proj(at); if (!q || q[0] < -5 || q[1] < -5 || q[0] > w + 5 || q[1] > h + 5) continue;
        const k = Math.min(sizes - 1, Math.floor(c * sizes)), r = base * (0.4 + 0.6 * c); near[k]!.moveTo(q[0] + r, q[1]); near[k]!.arc(q[0], q[1], r, 0, 7);
      }
      ctx.fillStyle = ink.dot; near.forEach((p, k) => { ctx.globalAlpha = 0.35 + 0.65 * (k + 1) / sizes; ctx.fill(p); }); ctx.globalAlpha = 1;
      if (daylight) { // night side, in three steps of twilight
        const [slng, slat] = subsolar(Date.now()); const night: [number, number] = [wrap(slng + 180), -slat];
        ctx.fillStyle = ink.night;
        for (const r of [90, 84, 78]) { ctx.beginPath(); path(geoCircle().center(night).radius(r)()); ctx.fill(); }
      }
      if (!flat) { sphere(); ctx.strokeStyle = ink.rim; ctx.lineWidth = 1.5; ctx.stroke(); }
      if (zoom >= 1.5) { // country names, biggest first, skipping any that would overlap
        ctx.font = "500 11px Azetica, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = ink.text; ctx.strokeStyle = ink.around; ctx.lineWidth = 3; ctx.lineJoin = "round";
        const taken = groups.current.map(c => proj([c.lng, c.lat])).filter(q => !!q).map(q => [q[0] - 22, q[1] - 22, q[0] + 22, q[1] + 22]);
        for (const l of LABELS) {
          if (l.size * scale < 34) break;
          if (!flat && geoDistance(l.at, [lng, lat]) > 1.25) continue;
          const q = proj(l.at); if (!q || q[0] < 0 || q[0] > w || q[1] < 0 || q[1] > h) continue;
          const half = ctx.measureText(l.name).width / 2 + 3; const r = [q[0] - half, q[1] - 8, q[0] + half, q[1] + 8];
          if (taken.some(t => r[0]! < t[2]! && r[2]! > t[0]! && r[1]! < t[3]! && r[3]! > t[1]!)) continue;
          taken.push(r); ctx.strokeText(l.name, q[0], q[1]); ctx.fillText(l.name, q[0], q[1]);
        }
      }
      for (const c of groups.current) {
        const pin = pins.current.get(c.key); if (!pin) continue;
        const p = proj([c.lng, c.lat]), d = flat ? 0 : geoDistance([c.lng, c.lat], [lng, lat]);
        const show = !!p && d < 1.5 && p[0] > -30 && p[0] < w + 30 && p[1] > -30 && p[1] < h + 30;
        pin.style.visibility = show ? "visible" : "hidden";
        if (show) {
          const active = c.visitors.some(v => v.id === selected);
          pin.style.transform = `translate(${p![0]}px,${p![1]}px) scale(${flat ? 1 : 0.72 + 0.28 * Math.cos(d)})`;
          pin.style.zIndex = active ? "999" : String(Math.round(100 + 100 * Math.cos(d)));
        }
      }
    };

    let raf = 0, last = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(64, t - last); last = t;
      const f = flight.current;
      if (f) {
        const k = clamp((t - f.start) / 1100, 0, 1), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
        view.current.lng = f.from.lng + (f.to.lng - f.from.lng) * e; view.current.lat = f.from.lat + (f.to.lat - f.from.lat) * e;
        setZoom(f.from.zoom * (f.to.zoom / f.from.zoom) ** e);
        if (k === 1) { view.current.lng = wrap(view.current.lng); flight.current = null; }
      } else if (latest.current.spin && !pointers.size) { view.current.lng = wrap(view.current.lng - dt * 0.004 / view.current.zoom); dirty.current = true; }
      const gap = latest.current.lift - lift.current;
      if (gap) { lift.current = Math.abs(gap) < 0.5 ? latest.current.lift : lift.current + gap * Math.min(1, dt / 120); dirty.current = true; }
      if (dirty.current) { dirty.current = false; draw(); }
      raf = requestAnimationFrame(frame);
    };

    const pointers = new Map<number, { x: number; y: number }>();
    const down = (e: PointerEvent) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); flight.current = null; latest.current.onTouch(); };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId); if (!p) return;
      const others = [...pointers].filter(([id]) => id !== e.pointerId).map(([, q]) => q);
      if (others[0]) { const o = others[0]; setZoom(view.current.zoom * Math.hypot(e.clientX - o.x, e.clientY - o.y) / Math.max(1, Math.hypot(p.x - o.x, p.y - o.y))); }
      else {
        const s = baseScale() * view.current.zoom * RAD;
        view.current.lng = wrap(view.current.lng - (e.clientX - p.x) / s); view.current.lat = clamp(view.current.lat + (e.clientY - p.y) / s, -80, 80); dirty.current = true;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); flight.current = null; latest.current.onTouch(); setZoom(view.current.zoom * Math.exp(-e.deltaY * 0.0016)); };
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); el.removeEventListener("wheel", wheel);
      cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", up);
    };
  }, []);

  const open = (c: Cluster) => {
    if (c.visitors.length === 1) return props.onSelect(c.visitors[0]!);
    if (new Set(c.visitors.map(v => v.place + v.cc)).size === 1) { props.onPlace(c.visitors[0]!.place); flyTo({ lng: c.lng, lat: c.lat }); }
    else flyTo({ lng: c.lng, lat: c.lat, zoom: view.current.zoom * 2.4 });
    props.onTouch();
  };
  const alone = (c: Cluster) => clusters.every(o => o === c || geoDistance([o.lng, o.lat], [c.lng, c.lat]) > 0.3), named = new Set(clusters.filter(alone).sort((a, b) => b.visitors.length - a.visitors.length).slice(0, props.names ?? 0).map(c => c.key));
  return <div className="globe" ref={box}>
    <canvas ref={canvas} role="img" aria-label="Map of where current visitors are" />
    {clusters.map(c => {
      const face = c.visitors.find(v => v.id === props.selected) ?? c.visitors[0]!; const n = c.visitors.length;
      const fresh = props.now - face.trail[0]!.at < 4000;
      return <button key={c.key} className={"pin" + (n > 1 ? " many" : "") + (face.id === props.selected ? " on" : "") + (fresh ? " fresh" : "")} style={{ visibility: "hidden" }}
        ref={el => { if (el) pins.current.set(c.key, el); else pins.current.delete(c.key); }}
        onClick={() => open(c)} aria-label={n === 1 ? `Visitor in ${face.place}` : `${n} visitors around ${face.place}`}>
        <b>{n > 1 ? n : ""}</b>{named.has(c.key) && <em>{face.place}</em>}
      </button>;
    })}
  </div>;
});

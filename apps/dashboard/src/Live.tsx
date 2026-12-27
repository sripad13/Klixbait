import { useCallback, useEffect, useMemo, useState } from "react";
import { useVisitors } from "./data";
import { useDark } from "./prefs";
import { Avatar } from "./realtime/Avatar";
import { countryName, Flag } from "./realtime/Flag";
import { Globe, type Visitor } from "./realtime/Globe";
import "./realtime/realtime.css";
const nothing = () => {};
const ago = (ms: number) => ms < 45_000 ? "Just now" : `${Math.max(1, Math.round(ms / 60_000))}m ago`;

/** The live map in small. The whole panel is one link to the full view. */
export default function Live({ site }: { site: string }) {
  const loaded = useVisitors(site, useCallback(nothing, [])), [dark] = useDark(), [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const list = useMemo(() => (loaded ?? []).map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })), [loaded]);
  const pinned = useMemo(() => list.filter((v): v is Visitor => v.lat !== null && v.lng !== null), [list]);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return <a className="panel live" href="#realtime" aria-label={`${list.length} on the site now. Open the live map`}>
    <div className="live-head"><span><i className="dot" />On the site now</span><strong>{loaded ? list.length : "–"}</strong></div>
    <div className="live-globe" inert><Globe visitors={pinned} flat={false} daylight={false} dark={dark} spin={!calm} now={now} lift={0} onSelect={nothing} onPlace={nothing} onZoom={nothing} onTouch={nothing} /></div>
    <ul>{list.slice(0, 3).map(v => { const p = v.trail[v.trail.length - 1]!; return <li key={v.id}><span className="face-wrap"><Avatar id={v.id} /><Flag cc={v.cc} /></span><span className="who"><strong>{v.place}</strong><small>{p.path}</small></span><small>{ago(now - p.at)}</small></li>; })}
      {loaded && !list.length && <li className="quiet">Nobody in the last 10 minutes. New visitors show up here by themselves.</li>}</ul>
    <b>Open live map</b>
  </a>;
}

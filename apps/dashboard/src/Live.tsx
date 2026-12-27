import { useCallback, useEffect, useMemo, useState } from "react";
import { useVisitors } from "./data";
import { useDark } from "./prefs";
import { Avatar } from "./realtime/Avatar";
import { countryName, Flag } from "./realtime/Flag";
import { Globe, type Visitor } from "./realtime/Globe";
import { ago } from "./ui";
import "./realtime/realtime.css";
const nothing = () => {};

/** The globe in the sky panel, and who is on the site. All of it is one link to the live map. */
export default function Live({ site }: { site: string }) {
  const loaded = useVisitors(site, useCallback(nothing, [])), [dark] = useDark(), [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const list = useMemo(() => (loaded ?? []).map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })), [loaded]);
  const pinned = useMemo(() => list.filter((v): v is Visitor => v.lat !== null && v.lng !== null), [list]), last = list[0];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return <a className="live" href="#realtime" aria-label={`${list.length} on the site now. Open the live map`}>
    <div className="live-globe" inert><Globe visitors={pinned} flat={false} daylight={false} dark={dark} spin={!calm} now={now} lift={0} onSelect={nothing} onPlace={nothing} onZoom={nothing} onTouch={nothing} /></div>
    <div className="live-now"><p><i className={list.length ? "dot" : "dot off"} /><b>{loaded ? list.length : "–"}</b> on the site now</p>
      {last && <p className="latest"><span className="face-wrap"><Avatar id={last.id} /><Flag cc={last.cc} /></span><span className="who"><strong>{last.place}</strong><small>{last.trail[last.trail.length - 1]!.path}</small></span><small>{ago(now - last.trail[last.trail.length - 1]!.at)}</small></p>}</div>
  </a>;
}

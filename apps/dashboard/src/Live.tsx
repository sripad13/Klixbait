import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useVisitors } from "./data";
import { countryName } from "./realtime/Flag";
import { Globe, type Visitor } from "./realtime/Globe";
import "./realtime/realtime.css";
const nothing = () => {};

/** The globe behind the headline, turned by the people on the site, and the way in to the live view. */
export default function Live({ site }: { site: string }) {
  const loaded = useVisitors(site, useCallback(nothing, [])), [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const pinned = useMemo(() => (loaded ?? []).map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })).filter((v): v is Visitor => v.lat !== null && v.lng !== null), [loaded]);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, n = loaded?.length;
  return <>
    <div className="hero-globe" inert><Globe visitors={pinned} flat={false} daylight={false} dark spin={!calm} now={now} lift={0} names={4} home={{ lng: 52, lat: 24 }} onSelect={nothing} onPlace={nothing} onZoom={nothing} onTouch={nothing} /></div>
    <a className="hero-live" href="#realtime"><i className={n ? "dot" : "dot off"} /><span><b>{n ?? "–"}</b> on the site now</span><ArrowUpRight /></a>
  </>;
}

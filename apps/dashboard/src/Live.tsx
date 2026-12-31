import { useEffect, useMemo, useState } from "react";
import type { LiveVisitor } from "./data";
import { countryName } from "./realtime/Flag";
import { Globe, type Visitor } from "./realtime/Globe";
import "./realtime/realtime.css";
const nothing = () => {};

/** The globe behind the headline, with the people on the site. */
export default function Live({ people }: { people?: LiveVisitor[] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const pinned = useMemo(() => (people ?? []).map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })).filter((v): v is Visitor => v.lat !== null && v.lng !== null), [people]);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return <div className="hero-globe" inert><Globe visitors={pinned} flat={false} daylight={false} dark spin={!calm} now={now} lift={0} names={4} home={{ lng: 52, lat: 24 }} onSelect={nothing} onPlace={nothing} onZoom={nothing} onTouch={nothing} /></div>;
}

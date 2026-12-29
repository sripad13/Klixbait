import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, Check, Minus } from "lucide-react";
import { countryName, Flag } from "./realtime/Flag";
import { Globe, type Visitor } from "./realtime/Globe";
import { pageLabel } from "./pages";
import { sampleData, sampleReport, useSampleVisitors } from "./sample";
import { Against, Curve, storyLabel, times } from "./signals";
import type { SearchWords, Story } from "./data";
import { num } from "./ui";
import { Meter } from "./views";
import { signInOptions, type Options } from "./Account";
import logo from "/icon.svg";
import "./realtime/realtime.css";
import "./landing.css";
const nothing = () => {}, TITLES = new Map(sampleReport("30").pages.map(p => [p.name, p.title]));

/** The product's own globe, fed with made-up visitors and labelled so. */
function SampleGlobe() {
  const [last, setLast] = useState<Visitor>(), [now, setNow] = useState(Date.now), all = useSampleVisitors(useCallback(v => setLast(v as Visitor), []));
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const pinned = useMemo(() => all.map(v => ({ ...v, place: v.city ?? (v.cc ? countryName(v.cc) : "Unknown place") })).filter((v): v is Visitor => v.lat !== null && v.lng !== null), [all]), calm = matchMedia("(prefers-reduced-motion: reduce)").matches, v = last ?? pinned[0];
  return <><div className="l-globe" inert aria-hidden="true"><Globe visitors={pinned} flat={false} daylight={false} dark spin={!calm} now={now} lift={0} names={5} home={{ lng: 48, lat: 20 }} onSelect={nothing} onPlace={nothing} onZoom={nothing} onTouch={nothing} /></div>
    {v && <p className="l-now" key={v.id}>{v.cc && <Flag cc={v.cc} />}<span><b>{v.city ?? countryName(v.cc!)}</b> opened {pageLabel(v.trail[v.trail.length - 1]!.path, TITLES.get(v.trail[v.trail.length - 1]!.path))}</span><small>Sample visitors</small></p>}</>;
}

/** A page drawn small, with the marks a heatmap leaves on it. */
const TAPS: [number, number, number][] = [[52, 45, 58], [28, 21, 32], [76, 57, 34], [40, 62, 26], [24, 84, 26]];
const HeatPage = () => <figure className="l-heat" aria-label="A sample story with its heatmap: most taps land on the play button a third of the way down, and 38% of readers get to the last line shown"><div className="l-page"><i className="t" /><i className="t s" /><i className="pic" /><b>Play the quiz</b>{[96, 100, 88, 97, 60].map((w, i) => <i key={i} style={{ width: w + "%" }} />)}<i className="pic low" />{[100, 92, 97, 45].map((w, i) => <i key={"b" + i} style={{ width: w + "%" }} />)}
  {TAPS.map(([x, y, r]) => <em key={x} style={{ left: x + "%", top: y + "%", width: r * 2, height: r * 2 }} />)}</div>
  {([[34, 81], [62, 57], [92, 38]] as const).map(([y, p]) => <span key={y} style={{ top: y + "%" }}><b>{p}%</b> get this far</span>)}</figure>;

type Mark = true | false | string;
const TOOLS = ["Kliqbaits", "Google Analytics", "Plausible", "Microsoft Clarity"];
const ROWS: [string, Mark[]][] = [
  ["Counts visits with a common ad blocker on", [true, false, "If you set up a proxy", false]],
  ["Works without cookies", [true, false, true, false]],
  ["Heatmaps of taps and reading depth", [true, false, "Reading depth only", true]],
  ["Taps that go wrong: repeated, or on something dead", [true, false, false, true]],
  ["Each new story against your usual one, hour by hour", [true, false, false, false]],
  ["Game starts, finishes and replays", ["Built in", "You set up events", "You set up goals", "You set up events"]],
  ["Recordings of single visits", [false, false, false, true]],
];
const Cell = ({ v }: { v: Mark }) => v === true ? <><Check className="yes" aria-hidden="true" /><span className="sr">Yes</span></> : v === false ? <><Minus aria-hidden="true" /><span className="sr">No</span></> : <>{v}</>;

export default function Landing() {
  const [options, setOptions] = useState<Options>(); useEffect(() => { signInOptions().then(setOptions, nothing); }, []);
  const [stories, words] = useMemo(() => [sampleData("stories?days=30") as Story[], sampleData("search?days=30") as SearchWords], []);
  const s = stories[0]!, near = words.state === "ready" ? words.words.filter(w => w.position! > 3.5 && w.position! <= 15).sort((a, b) => b.shown - a.shown).slice(0, 4) : [];
  const full = options?.left === 0, start = full ? <a className="primary" href="#login">Sign in</a> : <a className="primary" href="#signup">Add your site</a>;
  const places = options && (full ? "All three places are taken for now." : `${options.left} of 3 places open`);
  return <div className="landing night">
    <header className="topbar"><a className="brand" href="#"><img src={logo} alt="" width="34" height="34" /><span>Kliqbaits</span></a><nav aria-label="On this page"><a href="#see">What you see</a><a href="#versus">Compare</a><a href="#privacy">Privacy</a></nav><div className="tools"><a className="l-signin" href="#login">Sign in</a></div></header>
    <main>
      <section className="l-hero"><SampleGlobe /><div className="l-lead"><h1>Count readers even with ad blockers on and cookies off</h1><p>Then see who is on your site right now, how far they read, where they tap, and whether today's story is beating your usual one.</p><div className="l-go">{start}{places && <span>{places}</span>}</div></div></section>

      <div className="l-wrap" id="see">
        <section className="l-row"><div className="l-say"><h2>By lunch, you know if a story is working</h2><p>Every new story is drawn against your own usual story at the same age. Two hours in, you can see whether to push it, follow it up or leave it alone.</p></div>
          <article className="panel stories"><h3>{storyLabel(s)}</h3><div><p className="stat"><strong>{num.format(s.views)}</strong>views in {Math.floor(s.age)} h, <Against v={times(s)} /> the usual</p><ul><li><span>Read most of it</span><span className="value"><Meter v={s.most} /></span></li></ul></div><Curve s={s} /></article></section>
        <section className="l-row"><div className="l-say"><h2>See the line where people stop reading</h2><p>The heatmap opens on your real page. It shows where people tap, how far down they get, and the buttons they press that do nothing.</p></div><HeatPage /></section>
        <section className="l-three">
          <div><h2>The searches just out of reach</h2><p>Google's own figures, sorted to show the words where you sit just below the top.</p><table><thead><tr><th scope="col">Search</th><th scope="col">Shown</th><th scope="col">Position</th></tr></thead><tbody>{near.map(w => <tr key={w.name}><th scope="row">{w.name}</th><td>{num.format(w.shown)}</td><td>{w.position!.toFixed(1)}</td></tr>)}</tbody></table></div>
          <div><h2>Numbers without the robots</h2><p>Visits that look automated are taken out of every figure, and listed so you can judge for yourself.</p><p className="l-big"><strong>9.2%</strong>of visits left out</p><ul><li>From a server company<b>58%</b></li><li>Gone in seconds, untouched<b>31%</b></li><li>Browser run by a program<b>11%</b></li></ul></div>
          <div><h2>A tap on the shoulder</h2><p>Your phone hears about it when a page takes off or the site goes quiet, even with Kliqbaits closed.</p><div className="l-note"><BellRing /><div><b>A page is taking off</b><span>FPL tips for gameweek 15 had 412 views in the last hour, 4 times its usual.</span></div></div></div>
        </section>
        <p className="l-sample">All figures above are samples.</p>

        <section id="versus" className="l-versus"><h2>How it compares</h2><p>Built for people who publish stories and games. If you need to watch single visits or measure a shop's ads, one of the others will suit you better.</p>
          <table><thead><tr><td />{TOOLS.map(t => <th scope="col" key={t}>{t}</th>)}</tr></thead><tbody>{ROWS.map(([name, marks]) => <tr key={name}><th scope="row">{name}</th>{marks.map((m, i) => <td key={i} data-tool={TOOLS[i]}><Cell v={m} /></td>)}</tr>)}</tbody></table>
          <p className="l-sample">As each tool comes out of the box, checked in December 2026. Tools change, so look before you decide.</p>
          <p className="l-sample">Ad blockers work from lists of known addresses. Kliqbaits is on none of the lists behind uBlock Origin, AdGuard, Brave and Firefox, checked in December 2026. Lists change, some blockers hide part of the reading figures, and one set to stop every outside script stops Kliqbaits too.</p></section>

        <section id="privacy" className="l-privacy"><h2>What it keeps about your readers</h2><div><section><h3>Kept</h3><ul><li>The page, the time, and the site that sent them</li><li>How far they read, for how long, and where on the page they tapped</li><li>Country, kind of device and browser</li><li>City, for 24 hours, so the live map works</li></ul></section><section><h3>Never kept</h3><ul><li>Cookies or an ID that follows someone from visit to visit</li><li>IP addresses</li><li>Anything people type</li><li>Recordings of a visit</li></ul></section></div>
          <p>To count returning readers, the reader's own browser remembers the date of its last visit. Kliqbaits doesn't do this in Europe, or for anyone who asks not to be tracked.</p></section>

        <section className="l-end"><h2>Add one line to your site, and you're counting</h2><div className="l-go">{start}{places && <span>{places}</span>}</div></section>
      </div>
    </main>
    <footer className="l-foot"><span>Kliqbaits</span><a href="#login">Sign in</a><a href="#owner">Owner login</a></footer>
  </div>;
}

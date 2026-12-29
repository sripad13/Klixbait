import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { query, useApi, type Alert, type Games, type GoalResult, type Bots, type Insights, type Report, type SearchWords, type Story } from "./data";
import { gameName } from "./pages";
import { PageName } from "./PageName";
import { num, pageLink, places, plain, share } from "./ui";
import { Against, readers, storyLabel, times } from "./signals";
import { Meter, speed } from "./views";
import { within, type Period } from "./Period";

function Panel({ title, go, wide, children }: { title: string; go?: [string, string]; wide?: boolean; children: ReactNode }) {
  return <section className={"panel" + (wide ? " wide" : "")}><header><h2>{title}</h2>{go && <a href={go[0]} aria-label={go[1]} title={go[1]}><ArrowRight /></a>}</header>{children}</section>;
}
const Quiet = ({ children }: { children: ReactNode }) => <p className="quiet">{children}</p>;
const Line = ({ label, children, href }: { label: ReactNode; children: ReactNode; href?: string }) => <li>{href ? <a href={href}>{label}</a> : <span>{label}</span>}<span className="value">{children}</span></li>;
const Status = ({ state, children }: { state: "good" | "fair" | "bad"; children: ReactNode }) => <span className={"status " + state}><i />{children}</span>;

/** What the other reports have to say, one panel each. */
export function Panels({ r, site, period, alerts, onError }: { r: Report; site: string; period: Period; alerts?: Alert[]; onError?(code: string): void }) {
  const q = query(site, within(period)), { data: i } = useApi<Insights>("insights?" + q, onError), { data: games } = useApi<Games>("games?" + q, onError), { data: goals } = useApi<GoalResult[]>("goals?" + q, onError), { data: stories } = useApi<Story[]>("stories?" + q, onError), { data: words } = useApi<SearchWords>("search?" + q, onError), { data: bots } = useApi<Bots>("bots?" + q, onError), seen = readers(r);
  const read = i?.pages.filter(p => p.most !== null).slice(0, 5), v = r.totals.visits, ai = r.sources.filter(s => s.kind === "ai"), fromAi = ai.reduce((a, s) => a + s.n, 0), sum = (k: "starts" | "ends") => games?.reduce((a, g) => a + g[k], 0) ?? 0;
  const views = i?.pages.reduce((a, p) => a + p.n, 0) ?? 0, most = views ? i!.pages.reduce((a, p) => a + (p.most ?? 0) * p.n, 0) / views : null, lcp = i?.speed.lcp ?? null, wrong = i?.stuck.reduce((a, s) => a + s.rage + s.dead, 0) ?? 0, latest = alerts?.[0];
  return <div className="panels">
    <Panel title="Reading" go={["#pages", "All pages and heatmaps"]} wide>
      <div className="split"><p className="stat"><strong>{most === null ? "–" : `${Math.round(most * 100)}%`}</strong>of views get most of the way through a page</p>
        {read?.length ? <ul>{read.map(p => <Line key={p.name} label={<PageName name={p.name} short />} href={pageLink(p.name)}><Meter v={p.most} /></Line>)}</ul> : <Quiet>Fills up as people read. The first results appear within minutes.</Quiet>}</div>
    </Panel>
    <Panel title="Health" go={["#health", "Alerts, speed and broken links"]}>
      <ul><Line label="Loading speed">{lcp === null ? "–" : <Status state={lcp <= 2500 ? "good" : lcp <= 4000 ? "fair" : "bad"}>{speed(lcp)}</Status>}</Line>
        <Line label="Broken links">{i ? <Status state={i.missing.length ? "fair" : "good"}>{i.missing.length || "None"}</Status> : "–"}</Line><Line label="Taps that go wrong">{i ? <Status state={wrong ? "fair" : "good"}>{wrong ? num.format(wrong) : "None"}</Status> : "–"}</Line>
        <Line label="Latest alert">{latest ? latest.title : "None"}</Line></ul>
    </Panel>
    <Panel title="Newest stories" go={["#stories", "Every new story"]} wide>
      {stories?.length ? <ul className="tall">{stories.slice(0, 4).map(s => <Line key={s.name} label={<>{storyLabel(s)}<small>{s.age < 24 ? `${num.format(s.views)} ${s.views === 1 ? "view" : "views"} in ${s.age < 1 ? "its first hour" : `${Math.floor(s.age)} h`}` : `${num.format(s.views)} views in its first 24 h`}</small></>} href={pageLink(s.name)}>{times(s) === null ? "" : <span className="against"><Against v={times(s)} /> usual</span>}</Line>)}</ul> : <Quiet>A story shows up here with its first reader, next to how your stories usually start.</Quiet>}
    </Panel>
    <Panel title="Google searches" go={["#search", "Every search"]}>
      {words?.state === "ready" ? <><p className="stat"><strong>{num.format(words.total.clicks)}</strong>clicks from search</p><ul>{words.words.slice(0, 4).map(w => <Line key={w.name} label={<span>{w.name}</span>}>{num.format(w.clicks)}</Line>)}</ul></> : <><Quiet>The words people search for before they open your stories, straight from Google.</Quiet><a className="ghost" href="#search">{words && words.state !== "setup" ? "Connect Google" : "Set up Google"}</a></>}
    </Panel>
    <Panel title="Games" go={["#games", "Every game"]}>
      {games?.length ? <><p className="stat"><strong>{num.format(sum("starts"))}</strong>started, {share(Math.min(sum("ends"), sum("starts")), sum("starts"))} finished</p><ul>{games.slice(0, 4).map(g => <Line key={g.name} label={gameName(g.name)} href={pageLink(g.name)}>{num.format(g.starts)}</Line>)}</ul></> : <Quiet>No games played in this period yet.</Quiet>}
    </Panel>
    <Panel title="Goals" go={["#goals", "Every goal"]}>
      {goals?.length ? <ul className="tall">{goals.slice(0, 4).map(g => <Line key={g.id} label={<>{g.name}<small>{num.format(g.reached)} visits</small></>}><b>{share(g.reached, g.visits)}</b></Line>)}{goals.length < 3 && <li><a href="#goals" className="add">Add a goal</a></li>}</ul> : <><Quiet>A goal is something you want visitors to do. Set one to see which sources bring people who do it.</Quiet><a className="ghost" href="#goals">Set a goal</a></>}
    </Panel>
    <Panel title="AI assistants" go={["#sources", "All sources"]}>
      <p className="stat"><strong>{share(fromAi, v)}</strong>of visits come from an assistant's answer</p>{ai.length ? <ul>{plain(ai).slice(0, 4).map(s => <Line key={s.key} label={s.label}>{num.format(s.n)}</Line>)}</ul> : <Quiet>Nobody has arrived from one in this period.</Quiet>}
    </Panel>
    <Panel title="Countries" go={["#audience", "The whole audience"]} wide>{r.countries.length ? <ul className="two">{places(r).slice(0, 10).map(c => <Line key={c.key} label={c.label}><Meter v={v ? c.n / v : null} /></Line>)}</ul> : <Quiet>No locations in this period.</Quiet>}</Panel>
    {r.sites.length > 1 ? <Panel title="Websites"><ul className="tall">{r.sites.map(s => <Line key={s.name} label={<>{s.name}<small>{num.format(s.n)} visits</small></>}><b>{share(s.n, v)}</b></Line>)}</ul></Panel> : <Panel title="Devices" go={["#audience", "The whole audience"]}><ul className="tall">{r.devices.map(d => <Line key={d.name} label={<>{d.name === "mobile" ? "Phone" : d.name === "desktop" ? "Laptop or desktop" : "Tablet"}<small>{num.format(d.n)} visits</small></>}><b>{share(d.n, v)}</b></Line>)}</ul></Panel>}
    <Panel title="Returning readers" go={["#audience", "The whole audience"]}>{seen.all ? <><p className="stat"><strong>{share(seen.back, seen.all)}</strong>of visits are from someone who was here before</p><ul>{seen.items.slice(0, 4).map(x => <Line key={x.key} label={x.label}>{share(x.n, seen.all)}</Line>)}</ul></> : <Quiet>Counting starts with the next visits. Nobody gets an ID for it.</Quiet>}</Panel>
    <Panel title="Browsers" go={["#audience", "The whole audience"]}><ul>{plain(r.browsers).slice(0, 6).map(b => <Line key={b.key} label={b.label}><Meter v={v ? b.n / v : null} /></Line>)}</ul></Panel>
    <Panel title="Suspected bots" go={["#bots", "All suspected bots"]}>{bots?.visits ? <><p className="stat"><strong>{share(bots.visits, bots.visits + bots.people)}</strong>of visits look automated, and are left out of your numbers</p><ul>{bots.networks.slice(0, 3).map(x => <Line key={x.name} label={x.name}>{num.format(x.n)}</Line>)}</ul></> : <Quiet>None in this period. They are left out of your numbers when they turn up.</Quiet>}</Panel>
  </div>;
}

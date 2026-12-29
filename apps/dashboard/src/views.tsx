import { useMemo, useState, type FormEvent } from "react";
import { Bell, CalendarDays, Search, TrendingDown, TrendingUp, Unplug, X } from "lucide-react";
import { api, ApiError, query, SAMPLE, useApi, type Alert, type Games, type GoalResult, type Group, type Insights, type Report, type Share } from "./data";
import { categories, gameName, inCategory, matches } from "./pages";
import { PageName, useLabel } from "./PageName";
import { DeviceAlerts, Readers, SuspectedBots } from "./signals";
import { ago, Choice, devices, Empty, Figures, kinds, length, linked, num, pageLink, places, plain, problem, Ranked, Section, share, short, sourceLabel, sources, Table, Waiting } from "./ui";
import { within, type Period } from "./Period";
export type ViewProps = { site: string; period: Period; r: Report; onError(code: string): void };
const pct = (v: number | null) => v === null ? "–" : `${Math.round(v * 100)}%`;
/** A share with a small bar beside it. */
export const Meter = ({ v }: { v: number | null }) => v === null ? <>–</> : <span className="share"><i className="meter"><i style={{ width: `${Math.min(100, v * 100)}%` }} /></i><span className="pct">{pct(v)}</span></span>;
export const speed = (ms: number | null) => ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`;
const PageLink = ({ name }: { name: string }) => <a href={pageLink(name)}><PageName name={name} /></a>;

export function PagesView({ site, period, r, onError }: ViewProps) {
  const [text, setText] = useState(""), [chosen, setChosen] = useState<string>(), { data } = useApi<Insights>("insights?" + query(site, within(period)), onError);
  const groups = useMemo(() => categories(r.pages), [r]), category = groups.some(g => g.key === chosen) ? chosen : undefined, reading = useMemo(() => new Map(data?.pages.map(p => [p.name, p])), [data]);
  const label = useLabel(), shown = r.pages.filter(p => inCategory(p.name, category) && (matches(p.name, text) || matches(label(p.name), text))), views = shown.reduce((a, p) => a + p.n, 0), narrowed = category !== undefined || text.trim() !== "";
  return <>    <div className="filter"><label className="search"><Search /><input type="search" value={text} onChange={e => setText(e.target.value)} placeholder="Search pages" aria-label="Search pages" />{text && <button aria-label="Clear search" onClick={() => setText("")}><X /></button>}</label>
      {groups.length > 0 && <div className="cats" role="group" aria-label="Category"><button aria-pressed={!category} onClick={() => setChosen(undefined)}>All</button>{groups.map(g => <button key={g.key} aria-pressed={category === g.key} onClick={() => setChosen(category === g.key ? undefined : g.key)}>{g.label} <b>{short.format(g.n)}</b></button>)}</div>}
      <p className="sum" role="status">{narrowed && shown.length > 0 && <><b>{num.format(views)}</b> {views === 1 ? "view" : "views"} on {num.format(shown.length)} {shown.length === 1 ? "page" : "pages"}, {share(views, r.totals.views)} of all views</>}</p></div>
    {shown.length === 0 ? <Empty>{narrowed ? "No page matches. Try a shorter word or choose All." : "No page views in this period."}</Empty>
      : <Table key={category + text} first="Page" rows={shown} limit={20} label={p => <PageLink name={p.name} />} columns={[{ head: "Views", cell: p => <b>{num.format(p.n)}</b>, by: p => p.n }, { head: "Visits", cell: p => num.format(p.visits), wide: true, by: p => p.visits }, { head: "Time", cell: p => length(reading.get(p.name)?.seconds ?? null), wide: true, by: p => reading.get(p.name)?.seconds ?? null }, { head: "Read most", cell: p => <Meter v={reading.get(p.name)?.most ?? null} />, by: p => reading.get(p.name)?.most ?? null }]} file="kliqbaits-pages" />}
    <div className="cols"><Ranked title="First page of the visit" unit="Visits" items={linked(r.entries)} total={r.totals.visits} limit={8} empty="No visits in this period." /><Ranked title="Last page of the visit" unit="Visits" items={linked(r.exits)} total={r.totals.visits} limit={8} empty="No visits in this period." /><Ranked title="Actions" unit="Times" items={plain(r.events)} limit={8} empty="Games report starts, finishes and shares here. To count something else, call klixbait.track(&quot;signup&quot;) on your site." /></div></>;
}

export function GamesView({ site, period, onError }: ViewProps) {
  const { data, error, reload } = useApi<Games>("games?" + query(site, period), onError); if (!data) return <Waiting error={error} retry={reload} what="your games" />;
  if (!data.length) return <Empty>No games played yet in this period. A game shows up here the first time someone starts it.</Empty>;
  const sum = (k: "players" | "starts" | "ends" | "shares" | "repeaters") => data.reduce((a, g) => a + g[k], 0), done = (g: { ends: number; starts: number }) => share(Math.min(g.ends, g.starts), g.starts);
  return <><Figures items={[["Games started", num.format(sum("starts"))], ["Finished", done({ ends: sum("ends"), starts: sum("starts") })], ["Played again in one visit", share(sum("repeaters"), sum("players"))], ["Shares", num.format(sum("shares"))]]} />
    <Section title="Every game"><Table first="Game" rows={data} label={g => <a href={pageLink(g.name)}>{gameName(g.name)}</a>} columns={[{ head: "Starts", cell: g => <b>{num.format(g.starts)}</b>, by: g => g.starts }, { head: "Players", cell: g => num.format(g.players), wide: true, by: g => g.players }, { head: "Finished", cell: g => <Meter v={g.starts ? Math.min(g.ends, g.starts) / g.starts : null} />, by: g => g.starts ? g.ends / g.starts : null }, { head: "Again", cell: g => share(g.repeaters, g.players), by: g => g.players ? g.repeaters / g.players : null }, { head: "Shares", cell: g => num.format(g.shares), wide: true, by: g => g.shares }]} file="kliqbaits-games" /></Section>
    <p className="foot">"Again" is the share of players who started the same game more than once in a visit. A player is one visit, so someone who comes back tomorrow counts again.</p></>;
}

export function GoalsView({ site, period, r, onError }: ViewProps) {
  const { data, error, reload } = useApi<GoalResult[]>("goals?" + query(site, period), onError), [kind, setKind] = useState<"page" | "event">("page"), [wrong, setWrong] = useState<string>(), [adding, setAdding] = useState(false);
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget, f = new FormData(form); setWrong(undefined); if (SAMPLE) return setWrong("This is sample data, so goals can't be added.");
    api("goals?site=" + encodeURIComponent(site), { method: "POST", body: JSON.stringify({ name: f.get("name"), target: f.get("target"), kind }) }).then(() => { form.reset(); setAdding(false); reload(); }, (x: ApiError) => setWrong(problem(x.code)));
  };
  const remove = (g: GoalResult) => { if (!SAMPLE) api(`goals?site=${encodeURIComponent(site)}&id=${g.id}`, { method: "DELETE" }).then(reload, (x: ApiError) => onError(x.code)); };
  if (!data) return <Waiting error={error} retry={reload} what="your goals" />;
  return <>{data.map(g => <Section key={g.id} title={g.name} note={<>{g.kind === "page" ? "Opened " : "Did "}<code>{g.target}</code></>} aside={<Remove what="goal" onRemove={() => remove(g)} />}>
      <p className="score"><strong>{share(g.reached, g.visits)}</strong> of visits, {num.format(g.reached)} in this period</p>
      {g.sources.length > 0 && <Table first="Where they came from" rows={g.sources.map(s => ({ ...s, key: s.name }))} limit={6} label={s => <span className="name">{sourceLabel(s.name, s.kind)}</span>} columns={[{ head: "Reached it", cell: s => <b>{num.format(s.n)}</b> }, { head: "Visits", cell: s => num.format(s.visits), wide: true }, { head: "Rate", cell: s => share(s.n, s.visits) }]} />}</Section>)}
    {data.length === 0 && !adding && <p className="lede">A goal is something you want visitors to do, such as open a game or share a result. Kliqbaits shows how many do it and which sources send them.</p>}
    {!adding ? <button className="primary" onClick={() => setAdding(true)}>Add a goal</button> : <form className="form" onSubmit={add}><h2>New goal</h2>
      <Choice label="Kind of goal" value={kind} onChange={setKind} options={[["page", "Opens a page"], ["event", "Does an action"]]} />
      <label>Name<input name="name" required maxLength={60} placeholder={kind === "page" ? "Opened a game" : "Finished a game"} /></label>
      <label>{kind === "page" ? "Page" : "Action"}<input name="target" required maxLength={300} list="targets" placeholder={kind === "page" ? "games.thesportzine.com/*" : "game_end"} autoCapitalize="none" autoCorrect="off" spellCheck={false} />{kind === "page" && <small>End with * to include every page below it.</small>}</label>
      <datalist id="targets">{(kind === "page" ? r.pages.slice(0, 200) : [...r.events, ...["game_start", "game_end", "game_share"].filter(n => !r.events.some(e => e.name === n)).map(name => ({ name }))]).map(x => <option key={x.name} value={x.name} />)}</datalist>
      <p className="wrong" role="alert">{wrong}</p><div className="buttons"><button className="primary">Save goal</button><button type="button" className="plain" onClick={() => { setAdding(false); setWrong(undefined); }}>Cancel</button></div></form>}</>;
}
/** Asks once more in place, so one stray tap removes nothing. */
export function Remove({ what, onRemove }: { what: string; onRemove(): void }) {
  const [sure, setSure] = useState(false);
  return sure ? <span className="buttons"><button className="plain danger" onClick={onRemove}>Remove {what}</button><button className="plain" onClick={() => setSure(false)}>Keep</button></span> : <button className="plain" onClick={() => setSure(true)}>Remove</button>;
}

export function SourcesView({ r }: ViewProps) {
  const own = r.sources.filter(s => s.kind === "own"), ai = r.sources.filter(s => s.kind === "ai"), n = ai.reduce((a, s) => a + s.n, 0), v = r.totals.visits;
  return <><div className="cols two"><Ranked title="Kinds of source" unit="Visits" items={kinds(r)} total={v} empty="No visits in this period." /><Ranked title={n ? `AI assistants sent ${share(n, v)} of visits` : "AI assistants"} unit="Visits" items={plain(ai)} empty="No one has arrived from an AI assistant in this period. Being quoted without a click can't be seen from your site." /></div>
    <div className="cols two"><Ranked title="All sources" unit="Visits" items={sources(r)} total={v} limit={15} empty="No visits in this period." /><div><Ranked title="Campaigns" unit="Visits" items={plain(r.campaigns.filter(c => !/^kb-[a-z0-9]{6}$/.test(c.name)))} limit={8} empty="Links you tag yourself with utm_campaign are counted here." /><p className="foot">Links made in Kliqbaits have their own page: <a href="#posts">Posts</a>.</p></div></div>
    {own.length > 0 && <><Ranked title="Your own sites" unit="Visits" items={plain(own)} limit={8} empty="" /><p className="foot">Links from your other addresses. The browser only says which address came last, so where these people first came from isn't known.</p></>}</>;
}
export function AudienceView({ r, site, period, onError }: ViewProps) {
  const v = r.totals.visits;
  return <><div className="cols two"><Ranked title="Countries" unit="Visits" items={places(r)} total={v} limit={15} empty="No locations in this period." /><div><Ranked title="Devices" unit="Visits" items={devices(r)} total={v} empty="No devices in this period." /><Ranked title="Browsers" unit="Visits" items={plain(r.browsers)} total={v} empty="No browsers in this period." /></div></div>
    <p className="foot">Kliqbaits doesn't store IP addresses. City is kept for 24 hours for the live map, then deleted; only the country stays.</p>
    <Readers r={r} /><SuspectedBots site={site} period={period} onError={onError} /></>;
}

export function CompareView({ site, period, r, onError }: ViewProps) {
  const { data, error, reload } = useApi<Insights>("insights?" + query(site, period), onError), [by, setBy] = useState<"sections" | "authors" | "ages" | "folders">("sections");
  const folders = useMemo((): Group[] => {
    const reading = new Map(data?.pages.map(p => [p.name, p]));
    return categories(r.pages).map(c => { const all = r.pages.filter(p => inCategory(p.name, c.key)), read = all.flatMap(p => reading.get(p.name) ?? []), n = read.reduce((a, p) => a + p.n, 0), mean = (k: "scroll" | "most" | "seconds") => n ? read.reduce((a, p) => a + (p[k] ?? 0) * p.n, 0) / n : null; return { name: c.label, pages: all.length, n: c.n, visits: 0, scroll: mean("scroll"), most: mean("most"), seconds: mean("seconds") }; });
  }, [data, r]);
  if (!data) return <Waiting error={error} retry={reload} what="your groups" />;
  const rows = by === "folders" ? folders : data[by], best = by === "ages" ? undefined : rows.filter(g => g.most !== null && g.n >= 30).sort((a, b) => b.most! - a.most!)[0];
  return <><Choice label="Compare by" value={by} onChange={setBy} options={[["sections", "Sections"], ["authors", "Authors"], ["ages", "Age"], ["folders", "Folders"]]} />
    {rows.length === 0 ? <Empty>{by === "folders" ? "No two pages share a folder yet." : `No ${by === "ages" ? "publish dates" : by} seen yet. They come from the details your articles give search engines, starting with the next visit.`}</Empty> : <>
      {best && rows.length > 1 && <p className="lede"><b>{best.name}</b> holds readers best: {pct(best.most)} get three quarters of the way down.</p>}
      {by === "ages" && <p className="lede"><b>{share(rows.slice(0, 2).filter(g => g.name === "First day" || g.name === "First week").reduce((a, g) => a + g.n, 0), rows.reduce((a, g) => a + g.n, 0))}</b> of dated views come in an article's first week.</p>}
      <Table first={by === "authors" ? "Author" : by === "sections" ? "Section" : by === "ages" ? "Age when read" : "Folder"} rows={rows} label={g => g.name} columns={[{ head: "Views", cell: g => <b>{num.format(g.n)}</b>, by: g => g.n }, { head: "Pages", cell: g => num.format(g.pages), wide: true, by: g => g.pages }, { head: "Per page", cell: g => num.format(Math.round(g.n / g.pages)), by: g => g.n / g.pages }, { head: "Time", cell: g => length(g.seconds), wide: true, by: g => g.seconds }, { head: "Read most", cell: g => <Meter v={g.most} />, by: g => g.most }]} file={"kliqbaits-" + by} /></>}
    <p className="foot">"Read most" is the share of views that got at least three quarters of the way down the page.</p></>;
}

const ALERT_ICON: Record<string, typeof Bell> = { silent: Unplug, drop: TrendingDown, rise: TrendingUp, week: CalendarDays };
export function HealthView({ site, period, alerts, onError }: ViewProps & { alerts?: Alert[] }) {
  const { data, error, reload } = useApi<Insights>("insights?" + query(site, period), onError), slow = data?.pages.filter(p => p.lcp !== null && p.timed >= 5).sort((a, b) => b.lcp! - a.lcp!), all = data?.speed.lcp ?? null;
  return <><Section title="Alerts" note="Checked every hour: a site going quiet, a page taking off, and a summary each Monday."><DeviceAlerts />
      {!alerts?.length ? <Empty>Nothing to report. Alerts start once there is a week of visits to compare with.</Empty> : <ul className="alerts">{alerts.slice(0, 12).map(a => { const Icon = ALERT_ICON[a.kind] ?? Bell; return <li key={a.id} className={a.kind}><Icon /><div><strong>{a.title}</strong><p>{a.detail}</p></div><small>{ago(Date.now() - a.at)}</small></li>; })}</ul>}</Section>
    {!data ? <Waiting error={error} retry={reload} what="speed and links" /> : <>
      <Section title="Loading speed" note={all === null ? undefined : `Three in four views show their main content within ${speed(all)}. ${all <= 2500 ? "Google calls that good." : all <= 4000 ? "Google's mark for good is 2.5 s." : "That is slow: Google's mark for good is 2.5 s."}`}>
        {!slow?.length ? <Empty>Not enough views measured yet. A page is listed after five.</Empty> : <Table first="Slowest pages" rows={slow} limit={8} label={p => <PageLink name={p.name} />} columns={[{ head: "Loads in", cell: p => <b className={p.lcp! > 4000 ? "bad" : p.lcp! > 2500 ? "fair" : "good"}>{speed(p.lcp)}</b>, by: p => p.lcp }, { head: "Views measured", cell: p => num.format(p.timed), wide: true, by: p => p.timed }]} />}</Section>
      <Section title="Taps that go wrong" note="Quick repeated taps on one spot, and taps on something that looks like a button but does nothing.">
        {!data.stuck.length ? <Empty>None seen in this period.</Empty> : <Table first="Page" rows={data.stuck} limit={8} label={p => <PageLink name={p.name} />} columns={[{ head: "Repeated", cell: p => <b>{num.format(p.rage)}</b>, by: p => p.rage }, { head: "Did nothing", cell: p => <b>{num.format(p.dead)}</b>, by: p => p.dead }, { head: "Views", cell: p => num.format(p.views), wide: true }]} />}</Section>
      <Section title="Broken links" note="Addresses people opened that don't exist.">
        {!data.missing.length ? <Empty>None found in this period.</Empty> : <Table first="Address" rows={data.missing} limit={10} label={m => <>{m.name}<small>{m.source ? `Linked from ${m.source}` : "Typed in, or the link's page is unknown"}</small></>} columns={[{ head: "Times", cell: m => <b>{num.format(m.n)}</b> }, { head: "Last", cell: m => ago(Date.now() - m.at), wide: true }]} />}</Section></>}</>;
}

export function SharingView({ site, onError }: ViewProps) {
  const { data, error, reload } = useApi<Share[]>("shares?site=" + encodeURIComponent(site), onError), [link, setLink] = useState<string>(), [copied, setCopied] = useState(false), [wrong, setWrong] = useState<string>();
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; setWrong(undefined); if (SAMPLE) return setWrong("This is sample data, so links can't be made.");
    api<{ key: string }>("shares?site=" + encodeURIComponent(site), { method: "POST", body: JSON.stringify({ name: new FormData(form).get("name") }) }).then(({ key }) => { setLink(`${location.origin}/#share=${key}`); setCopied(false); form.reset(); reload(); }, (x: ApiError) => setWrong(problem(x.code)));
  };
  return <><p className="lede">A link that opens a view-only report without your password, for a sponsor or partner. It shows visits, pages, sources and countries. Private game rooms, live visitors and settings stay hidden.</p>
    <form className="form" onSubmit={add}><label>Who is it for?<input name="name" required maxLength={60} placeholder="Kit sponsor" /></label><p className="wrong" role="alert">{wrong}</p><button className="primary">Create link</button></form>
    {link && <div className="notice"><p>Copy it now. It won't be shown again, but you can always make a new one.</p><code className="link">{link}</code><button className="primary" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy link"}</button></div>}
    <Section title="Links in use">{!data ? <Waiting error={error} retry={reload} what="links" /> : !data.length ? <Empty>No links yet.</Empty> : <ul className="links">{data.map(s => <li key={s.id}><div><strong>{s.name}</strong><small>Made {ago(Date.now() - s.created).toLowerCase()}</small></div><Remove what="link" onRemove={() => { if (!SAMPLE) api(`shares?site=${encodeURIComponent(site)}&id=${s.id}`, { method: "DELETE" }).then(reload, (x: ApiError) => onError(x.code)); }} /></li>)}</ul>}</Section></>;
}

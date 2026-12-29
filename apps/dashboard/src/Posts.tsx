import { useState, type FormEvent } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { api, ApiError, query, SAMPLE, useApi, type PostResult } from "./data";
import { useLabel } from "./PageName";
import { Empty, length, num, pageLink, problem, Section, sourceLabel, Table, Waiting } from "./ui";
import { Meter, Remove, type ViewProps } from "./views";
const PLACES: [string, string, string][] = [["x", "X", "social"], ["instagram", "Instagram", "social"], ["facebook", "Facebook", "social"], ["whatsapp", "WhatsApp", "social"], ["telegram", "Telegram", "social"], ["reddit", "Reddit", "social"], ["threads", "Threads", "social"], ["linkedin", "LinkedIn", "social"], ["youtube", "YouTube", "social"], ["newsletter", "Newsletter", "campaign"], ["other", "Somewhere else", "campaign"]];
const placeName = (p: string) => PLACES.find(x => x[0] === p)?.[1] ?? p, day = (t: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(t);

function CopyLink({ link, wide }: { link: string; wide?: boolean }) {
  const [copied, setCopied] = useState(false), go = () => void navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }, () => {});
  return wide ? <button className="primary" onClick={go}>{copied ? "Copied" : "Copy link"}</button> : <button className="icon" onClick={go} aria-label={copied ? "Copied" : "Copy link"} title={copied ? "Copied" : "Copy link"}>{copied ? <Check /> : <Copy />}</button>;
}
/** `first`: the page whose "Make a link" button was pressed. */
export function PostsView({ site, period, r, onError, first }: ViewProps & { first?: string }) {
  const { data, error, reload } = useApi<PostResult[]>("posts?" + query(site, period), onError), [made, setMade] = useState<{ link: string; place: string }>(), [wrong, setWrong] = useState<string>(), [busy, setBusy] = useState(false), label = useLabel();
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), place = String(f.get("place")); setWrong(undefined); if (SAMPLE) return setWrong("This is sample data, so links can't be made."); setBusy(true);
    api<PostResult>("posts?site=" + encodeURIComponent(site), { method: "POST", body: JSON.stringify({ page: f.get("page"), place, note: f.get("note") }) }).then(p => { setMade({ link: p.link, place }); setBusy(false); reload(); }, (x: ApiError) => { setWrong(problem(x.code)); setBusy(false); onError(x.code); });
  };
  const remove = (p: PostResult) => { if (!SAMPLE) void api(`posts?site=${encodeURIComponent(site)}&id=${p.id}`, { method: "DELETE" }).then(reload, (x: ApiError) => onError(x.code)); };
  return <><form className="post-form" onSubmit={add}>
      <label>Page<input key={first} name="page" required maxLength={1200} defaultValue={first} list="post-pages" placeholder="Paste a link, or pick a page" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      <datalist id="post-pages">{r.pages.slice(0, 200).map(p => <option key={p.name} value={p.name}>{label(p.name)}</option>)}</datalist>
      <label>Where you'll post it<span className="pick"><select name="place" defaultValue="x">{PLACES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><ChevronDown /></span></label>
      <label>Note, if you like<input name="note" maxLength={80} placeholder="Evening thread" /></label>
      <button className="primary" disabled={busy}>{busy ? "Making it" : "Make link"}</button></form>
    <p className="wrong" role="alert">{wrong}</p>
    {made && <div className="notice made"><p>Use this link in your {placeName(made.place) === "Somewhere else" ? "" : placeName(made.place) + " "}post. Make a new one for each post, so you can tell them apart.</p><code className="link">{made.link}</code><CopyLink key={made.link} link={made.link} wide /></div>}
    {!data ? <Waiting error={error} retry={reload} what="your posts" /> : !data.length ? <Empty>No links yet. Make one for your next post, and its visits, reading time and games show up here.</Empty>
      : <Section title="Your posts"><Table first="Post" rows={data.map(p => ({ ...p, name: p.id }))} limit={20} file="kliqbaits-posts" label={p => <span className="page-label post"><span>{sourceLabel(p.note || placeName(p.place), PLACES.find(x => x[0] === p.place)?.[2])}</span><small>{p.note && `${placeName(p.place)}, `}{day(p.created)}, <a href={pageLink(p.page)}>{label(p.page)}</a></small></span>}
        columns={[{ head: "Visits", cell: p => <b>{num.format(p.visits)}</b>, by: p => p.visits }, { head: "Time", cell: p => length(p.seconds), wide: true, by: p => p.seconds }, { head: "Read most", cell: p => <Meter v={p.most} />, by: p => p.most }, { head: "Games started", cell: p => p.starts ? num.format(p.starts) : "–", wide: true, by: p => p.starts }, { head: "Link", cell: p => <CopyLink link={p.link} /> }, { head: "", cell: p => <Remove what="post" onRemove={() => remove(p)} />, wide: true }]} /></Section>}
    <p className="foot">Counted in the period chosen above. The link carries the name of the post and nothing about the reader. Someone who forwards your link is counted with the same post. Removing a post only takes it off this list.</p></>;
}

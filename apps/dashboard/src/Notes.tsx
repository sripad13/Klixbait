import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { api, ApiError, SAMPLE, type Note } from "./data";
import { problem } from "./ui";
const today = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
export const noteDay = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: day.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric", timeZone: "UTC" }).format(Date.parse(day + "T00:00:00Z"));

/** The notes that fall inside the chart, numbered like its markers, and a form to add one. */
export function Notes({ site, notes, reload }: { site: string; notes: Note[]; reload(): void }) {
  const [open, setOpen] = useState(false), [wrong, setWrong] = useState<string>(), where = "notes?site=" + encodeURIComponent(site);
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); setWrong(undefined); if (SAMPLE) return setWrong("This is sample data, so notes can't be added.");
    api(where, { method: "POST", body: JSON.stringify({ day: f.get("day"), text: f.get("text") }) }).then(() => { setOpen(false); reload(); }, (x: ApiError) => setWrong(problem(x.code)));
  };
  return <div className="notes">
    {notes.length > 0 && <ol>{notes.map((n, i) => <li key={n.id}><i>{i + 1}</i><span>{n.text}<small>{noteDay(n.day)}</small></span><button className="icon" aria-label={`Remove note: ${n.text}`} title="Remove note" onClick={() => { if (!SAMPLE) api(`${where}&id=${n.id}`, { method: "DELETE" }).then(reload, () => {}); }}><X /></button></li>)}</ol>}
    {open ? <form onSubmit={add}><input name="day" type="date" required defaultValue={today()} max={today()} aria-label="Day" /><input name="text" required maxLength={140} placeholder="What happened?" aria-label="Note" autoFocus /><span className="buttons"><button className="primary">Save</button><button type="button" className="plain" onClick={() => { setOpen(false); setWrong(undefined); }}>Cancel</button></span>{wrong && <p className="wrong" role="alert">{wrong}</p>}</form>
      : <button className="more" onClick={() => setOpen(true)}><Plus />Add a note</button>}
  </div>;
}

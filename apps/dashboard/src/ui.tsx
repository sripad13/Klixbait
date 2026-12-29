import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUp, ArrowUpRight, Download, ExternalLink, House, Link2, Megaphone, Monitor, Search, Smartphone, Sparkles, Tablet, Users } from "lucide-react";
import type { Report } from "./data";
import { countryName, Flag } from "./realtime/Flag";
import { PageName } from "./PageName";

export const num = new Intl.NumberFormat("en"), short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const length = (s: number | null) => s === null ? "–" : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
/** A share as text. Small ones keep a decimal, so 3 of 400 isn't "1%". */
export const share = (n: number, of: number) => of ? `${(n / of * 100).toFixed(n && n / of < 0.0995 ? 1 : 0)}%` : "–";
export const pageLink = (name: string) => "#page=" + encodeURIComponent(name);
export const ago = (ms: number) => { const m = Math.round(ms / 60_000); return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

export function Change({ now, before }: { now: number | null; before: number | null }) {
  if (!before || now === null) return null;
  const p = (now - before) / before * 100, up = p >= 0;
  return <small className={up ? "change" : "change down"}>{up ? <ArrowUpRight /> : <ArrowDownRight />}{up ? "+" : ""}{Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1)}%</small>;
}
export function Section({ title, note, aside, children }: { title: string; note?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return <section className="sec"><div className="sec-head"><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{aside}</div>{children}</section>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [NoInfer<T>, string])[]; onChange(v: NoInfer<T>): void }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}</div>;
}

export type Item = { key: string; label: ReactNode; n: number; href?: string; note?: string };
/** A ranked list with a small bar per line. */
export function Ranked({ title, unit, items, total, empty, limit, more }: { title: string; unit: string; items: Item[]; total?: number; empty: ReactNode; limit?: number; more?: [string, string] }) {
  const [all, setAll] = useState(false), max = Math.max(1, ...items.map(i => i.n)), shown = limit && !all ? items.slice(0, limit) : items;
  return <Section title={title} aside={items.length > 0 && <span className="unit">{unit}</span>}>
    {items.length === 0 ? <Empty>{empty}</Empty> : <ol className="ranked">{shown.map(i => <li key={i.key}>
      {i.href ? <a className="name" href={i.href}>{i.label}</a> : <span className="name">{i.label}</span>}<i className="meter"><i style={{ width: `${i.n / max * 100}%` }} /></i><b>{num.format(i.n)}</b>{total !== undefined && <small>{share(i.n, total)}</small>}</li>)}</ol>}
    {limit !== undefined && items.length > limit && <button className="more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    {more && items.length > 0 && <a className="more" href={more[0]}>{more[1]}<ArrowRight /></a>}
  </Section>;
}

const KIND_ICON: Record<string, typeof Search> = { search: Search, ai: Sparkles, social: Users, referral: ExternalLink, direct: Link2, campaign: Megaphone, own: House };
const DEVICE_ICON: Record<string, typeof Search> = { mobile: Smartphone, desktop: Monitor, tablet: Tablet };
const KINDS: Record<string, string> = { search: "Search", direct: "Direct", social: "Social", ai: "AI assistants", referral: "Other sites", campaign: "Campaign links", own: "Your own sites" };
const withIcon = (Icon: typeof Search | undefined, text: string) => <>{Icon && <Icon />}<span>{text}</span></>;
export const sourceLabel = (name: string, kind?: string | null) => withIcon(KIND_ICON[kind ?? "direct"], name);
export const plain = (list: { name: string; n: number }[]): Item[] => list.map(x => ({ key: x.name, label: <span>{x.name}</span>, n: x.n }));
export const linked = (list: { name: string; n: number }[]): Item[] => list.map(x => ({ key: x.name, label: <PageName name={x.name} />, n: x.n, href: pageLink(x.name) }));
/** The owner's own addresses share one line, so the list shows who else sends people. */
export const sources = (r: Report): Item[] => {
  const own = r.sources.filter(x => x.kind === "own"), rest = r.sources.filter(x => x.kind !== "own");
  return (own.length ? [...rest, { name: KINDS.own!, kind: "own", n: own.reduce((a, x) => a + x.n, 0) }] : rest).sort((a, b) => b.n - a.n).map(x => ({ key: x.name + x.kind, label: sourceLabel(x.name, x.kind), n: x.n }));
};
export const places = (r: Pick<Report, "countries">): Item[] => r.countries.map(c => ({ key: c.name, label: <><Flag cc={c.name} /><span>{countryName(c.name)}</span></>, n: c.n }));
export const devices = (r: Report): Item[] => r.devices.map(d => ({ key: d.name, label: withIcon(DEVICE_ICON[d.name], d.name === "mobile" ? "Phone" : d.name === "desktop" ? "Laptop or desktop" : "Tablet"), n: d.n }));
export const kinds = (r: Report): Item[] => { const m = new Map<string, number>(); for (const s of r.sources) m.set(s.kind ?? "direct", (m.get(s.kind ?? "direct") ?? 0) + s.n); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: withIcon(KIND_ICON[k], KINDS[k] ?? k), n })); };

export type Column<T> = { head: string; cell(row: T): ReactNode; /** makes the column sortable, and is what the CSV holds */ by?(row: T): number | null; /** hidden on phones */ wide?: boolean };
const csvCell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) || /^[=+@-]/.test(s) && isNaN(Number(s)) ? `"${(/^[=+@-]/.test(s) && isNaN(Number(s)) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
function saveCsv(file: string, rows: unknown[][]) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" })); a.download = `${file}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
/** `file` names the CSV and turns its button on. */
export function Table<T extends { name: string }>({ first, rows, label, columns, limit = 15, file }: { first: string; rows: T[]; label(row: T): ReactNode; columns: Column<T>[]; limit?: number; file?: string }) {
  const [all, setAll] = useState(false), [sort, setSort] = useState<{ head: string; up: boolean }>();
  const by = columns.find(c => c.head === sort?.head)?.by, value = (r: T) => by?.(r) ?? -Infinity, sorted = by ? [...rows].sort((a, b) => (value(b) - value(a)) * (sort!.up ? -1 : 1) || 0) : rows;
  return <><table className="table"><thead><tr><th scope="col">{first}</th>{columns.map(c => <th key={c.head} scope="col" className={c.wide ? "wide" : undefined} aria-sort={sort?.head === c.head ? sort.up ? "ascending" : "descending" : undefined}>{c.by ? <button type="button" onClick={() => setSort({ head: c.head, up: sort?.head === c.head && !sort.up })}>{c.head}{sort?.head === c.head && (sort.up ? <ArrowUp /> : <ArrowDown />)}</button> : c.head}</th>)}</tr></thead>
    <tbody>{(all ? sorted : sorted.slice(0, limit)).map(r => <tr key={r.name}><th scope="row">{label(r)}</th>{columns.map(c => <td key={c.head} className={c.wide ? "wide" : undefined}>{c.cell(r)}</td>)}</tr>)}</tbody></table>
    <div className="table-end">{rows.length > limit && <button className="more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
      {file && rows.length > 0 && <button className="more quiet-link" onClick={() => saveCsv(file, [[first, ...columns.filter(c => c.by).map(c => c.head)], ...sorted.map(r => [r.name, ...columns.filter(c => c.by).map(c => c.by!(r))])])}><Download />Download CSV</button>}</div></>;
}
export const Figures = ({ items }: { items: [string, ReactNode, ReactNode?][] }) => <dl className="figures">{items.map(([k, v, extra]) => <div key={k}><dt>{k}</dt><dd>{v}{extra}</dd></div>)}</dl>;

export const PROBLEMS: Record<string, string> = {
  wrong_password: "That password isn't right.", too_many: "Too many tries. Wait a minute, then try again.", offline: "Can't reach Kliqbaits. Check your connection and try again.",
  not_configured: "No password is set yet. In Cloudflare, open klixbait-ingest, go to Settings, Variables and Secrets, and add a secret called DASHBOARD_PASSWORD with at least 12 characters.",
  wrong_login: "That email and password don't match. Passwords can't be reset by email yet.", bad_email: "That email address doesn't look right.", bad_password: "This browser couldn't prepare your password. Update it, or try another one.", short_password: "Use at least 10 characters.", email_taken: "This email already has an account. Sign in instead.",
  other_method: "This email already has an account with another way of signing in. Use that one.", full: "All three places are taken for now.", cancelled: "The sign-in wasn't finished. Try again.", bad_site: "Type your site's address, such as example.com. It has to start with https and be open to everyone.", site_taken: "Another account already counts this site.", one_site: "Your account already has a site.",
  bad_import: "This import can't go on. Reload the page and start it again.", import_ended: "The connection to Google has ended. Connect again to go on.", import_failed: "Google Analytics didn't answer. What came in so far is kept, so you can go on from here.",
  resting: "Your reports are resting until 5:30 am India time, so that counting never stops. New visits are still being counted.",
  no_share: "This link doesn't work any more. Ask the person who sent it for a new one.", unknown_page: "No one opened this page in this period. Try a longer one.", too_many_goals: "You have 20 goals. Remove one to add another.",
  bad_note: "Pick a day and write a note of up to 140 letters.", too_many_notes: "You have 300 notes. Remove one to add another.",
  push_failed: "The alert service didn't accept this device. Try again in a minute.", too_many_devices: "20 devices already get alerts. Turn one off first.", bad_device: "This browser's alert service isn't supported.",
  bad_page: "That page isn't on one of your sites. Paste its full link, or pick it from the list.", bad_post: "Choose where you'll post it, and keep the note under 80 letters.", too_many_posts: "You have 500 links. Remove one to make another.",
  bad_wish: "The app that sent you here left something out, or the request is too old. Start again from the app.", too_many_connections: "You have 20 connections. Remove one first.",
  bad_goal: "Fill in both fields. An action name can have up to 80 letters.", bad_name: "Give the link a name of up to 60 letters.",
};
export const problem = (code: string) => PROBLEMS[code] ?? "Something went wrong on the server. Try again.";
export function Waiting({ error, retry, what }: { error?: string; retry?(): void; what: string }) {
  return error ? <div className="notice" role="alert"><p>{problem(error)}</p>{retry && <button className="primary" onClick={retry}>Try again</button>}</div> : <div className="loading">Loading {what}</div>;
}

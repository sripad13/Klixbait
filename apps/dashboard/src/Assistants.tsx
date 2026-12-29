import { useEffect, useState } from "react";
import { api, ApiError, SAMPLE, useApi, type Connection } from "./data";
import { ago, Choice, Empty, problem, Section, Waiting } from "./ui";
import { Remove } from "./views";
import logo from "/icon.svg";
const STEPS = {
  claude: ["In Claude, open Customize, then Connectors.", "Choose Add custom connector, name it Kliqbaits and paste the address above.", "Press Connect. Kliqbaits opens and asks if Claude may read your figures.", "In a new chat, ask away."],
  chatgpt: ["In ChatGPT on a computer, open Settings and look for apps or connectors. Adding your own may need developer mode, and not every plan has it.", "Add a new one, name it Kliqbaits and paste the address above. Choose OAuth if it asks how to sign in.", "Kliqbaits opens and asks if ChatGPT may read your figures.", "In a new chat, choose Kliqbaits and ask away."],
};
const ASK = ["Which cricket stories held readers best this week?", "Which of my posts brought the most people yesterday?", "Compare the last seven days with the seven before.", "What do people search for just before they find us?"];
export function AssistantsView({ onError }: { onError(code: string): void }) {
  const { data, error, reload } = useApi<Connection[]>("connections", onError), [app, setApp] = useState<keyof typeof STEPS>("claude"), [copied, setCopied] = useState(false), address = (SAMPLE ? "https://kliqbaits.falsewinger.com" : location.origin) + "/mcp";
  return <><div className="notice"><h2>Your address for assistants</h2><code className="link">{address}</code><button className="primary" onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy address"}</button></div>
    <Section title="Connect it once" aside={<Choice label="Assistant" value={app} onChange={setApp} options={[["claude", "Claude"], ["chatgpt", "ChatGPT"]]} />}><ol className="steps">{STEPS[app].map(s => <li key={s}>{s}</li>)}</ol></Section>
    <Section title="Things to ask"><ul className="two plain-list">{ASK.map(q => <li key={q}>{q}</li>)}</ul></Section>
    <Section title="Connected">{!data ? <Waiting error={error} retry={reload} what="connections" /> : !data.length ? <Empty>No assistant is connected.</Empty> : <ul className="links">{data.map(c => <li key={c.id}><div><strong>{c.name}</strong><small>{c.host}, connected {ago(Date.now() - c.created).toLowerCase()}, {c.used ? `last used ${ago(Date.now() - c.used).toLowerCase()}` : "not used yet"}</small></div><Remove what="connection" onRemove={() => { if (!SAMPLE) void api("connections?id=" + c.id, { method: "DELETE" }).then(reload, (e: ApiError) => onError(e.code)); }} /></li>)}</ul>}</Section>
    <p className="foot">An assistant can read your reports and change nothing. It gets totals, never single visitors, and private game rooms stay hidden. What it reads goes to the company behind it, under your account there.</p></>;
}

type Wish = { name: string; host: string; local: boolean; known: boolean };
/** An assistant sent the person here to say yes or no. */
export function Allow({ ask, onDone }: { ask: string; onDone(): void }) {
  const [w, setW] = useState<Wish>(), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { api<Wish>("wish", { method: "POST", body: JSON.stringify({ ask }) }).then(setW, (e: ApiError) => setError(e.code)); }, [ask]);
  const say = (yes: boolean) => { setBusy(true); api<{ to: string }>("allow", { method: "POST", body: JSON.stringify({ ask, yes }) }).then(({ to }) => location.assign(to), (e: ApiError) => { setError(e.code); setBusy(false); }); };
  return <main className="login night"><form onSubmit={e => { e.preventDefault(); say(true); }}><div className="brand"><img src={logo} alt="" width="46" height="46" /><span>Kliqbaits</span></div>
    {!w ? <><h1>{error ? "This request can't be used" : "One moment"}</h1><p role="alert">{error && problem(error)}</p>{error && <button type="button" className="primary" onClick={onDone}>Open Kliqbaits</button>}</> : <>
      <h1>Let {w.name} read your figures?</h1><p className="login-note">It can read your reports and change nothing. Your answer goes to <b>{w.host}</b>.</p>
      {!w.known && <p className="login-note"><b>{w.local ? "This is a program on this computer." : "Kliqbaits doesn't know this app."}</b> Only allow it if you started this yourself, just now.</p>}
      <p role="alert">{error && problem(error)}</p><button className="primary" disabled={busy}>Allow</button><button type="button" className="plain deny" disabled={busy} onClick={() => say(false)}>Don't allow</button>
      <p className="login-note">You can end this at any time under More, Ask AI.</p></>}</form></main>;
}

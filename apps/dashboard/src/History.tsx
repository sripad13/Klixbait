// Brings in past figures from Google Analytics, one month per request, with this page doing the counting.
import { useState } from "react";
import { api, SAMPLE, useApi, type ApiError, type ImportState } from "./data";
import { num, problem, Section, Waiting } from "./ui";
import { Connect, Setup } from "./signals";
import { Remove, type ViewProps } from "./views";

const day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(d + "T12:00:00"));
const month = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(m + "-15T12:00:00"));
/** This many months in a row without a visit means the property wasn't there yet. */
const QUIET = 4, STORY_PARTS = 5;
type Ready = Extract<ImportState, { state: "ready" | "nothing" }>;
export function HistoryView({ site, onError, onDone }: Pick<ViewProps, "site" | "onError"> & { onDone(): void }) {
  const path = "history?site=" + encodeURIComponent(site), { data, error, reload } = useApi<ImportState>(path, onError), [step, setStep] = useState<{ part: number; text: string }>(), [wrong, setWrong] = useState<string>();
  const send = async (body: object): Promise<number> => { for (let go = 0; ; go++) try { return (await api<{ n: number }>(path, { method: "POST", body: JSON.stringify(body) })).n; } catch (e) { const code = (e as ApiError).code; if (go > 1 || (code !== "import_failed" && code !== "offline" && code !== "server")) throw e; await new Promise(r => setTimeout(r, 2000 * (go + 1))); } };
  const run = async ({ found, months }: Ready) => {
    setWrong(undefined); const each = months.length + STORY_PARTS, all = found.length * each;
    try {
      for (const [i, f] of found.entries()) {
        const base = { of: f.site, property: f.property }; let quiet = 0;
        for (const [j, m] of months.entries()) { setStep({ part: (i * each + j) / all, text: `${f.host}, ${month(m)}` }); quiet = await send({ ...base, step: "month", month: m }) ? 0 : quiet + 1; if (quiet === QUIET) break; }
        for (let p = 0; p < STORY_PARTS; p++) { setStep({ part: (i * each + months.length + p) / all, text: `${f.host}, recent stories` }); if (!await send({ ...base, step: "stories", part: p })) break; }
      }
      await api(path, { method: "POST", body: JSON.stringify({ step: "finish" }) }); onDone();
    } catch (e) { const code = (e as ApiError).code; setWrong(problem(code)); onError(code); }
    setStep(undefined); reload();
  };
  if (!data) return <Waiting error={error} retry={reload} what="what can be imported" />;
  const again = !!data.done, ready = data.state === "ready" ? data : undefined;
  return <>
    {data.done && !step && <ul className="links"><li><div><strong>{day(data.done.from)} to {day(data.done.to)}</strong><small>Shown in grey in the charts</small></div><Remove what="imported days" onRemove={() => { if (!SAMPLE) void api(path, { method: "DELETE" }).then(() => { reload(); onDone(); }, (e: ApiError) => onError(e.code)); }} /></li></ul>}
    {step ? <div className="notice importing"><h2>Importing your history</h2><p role="status">{step.text}</p><progress max={1} value={step.part} aria-label="Import" /><p>This takes a few minutes. Keep this page open until it's done.</p></div>
      : ready ? <Setup title={again ? "Import again" : "Ready to import"} action={<button className="primary" onClick={() => void run(ready)}>{wrong ? "Continue the import" : "Import up to two years"}</button>}>{ready.found.map(f => <p key={f.site}><b>{f.host}</b> from the property “{f.name}”, {num.format(f.visits)} visits</p>)}{wrong && <p className="wrong" role="alert">{wrong}</p>}</Setup>
      : data.state === "setup" ? <Setup title="Google isn't set up yet"><p>Kliqbaits needs its own Google client ID before it can read Google Analytics. Once it has one, a Connect button appears here.</p></Setup>
      : data.state === "connect" ? !again && <Setup title="Start with the visits you already have" action={<Connect text="Connect Google Analytics" history />}><p>Sign in with the Google account that can open your site in Google Analytics. Kliqbaits can only read the figures, and gives up its access once the import is done.</p></Setup>
      : data.state === "reconnect" ? <Setup title="Google needs you to sign in again" action={<Connect text="Reconnect Google Analytics" history />}><p>The connection has ended. Anything already imported stays.</p></Setup>
      : data.state === "nothing" ? <Setup title="Your site isn't in this Google account" action={<Connect text="Use another account" history />}><p>None of the Google Analytics properties in the connected account has visits for this site. Sign in with the account that has them.</p></Setup>
      : <Setup title="Google didn't answer" action={<button className="primary" onClick={reload}>Try again</button>}><p>If this keeps happening, check that the Google Analytics Data API and the Google Analytics Admin API are turned on in the Google Cloud project.</p></Setup>}
    {again && data.state === "connect" && <p className="foot"><a href="/api/google/start?for=history">Connect Google Analytics</a> to import these days again.</p>}
    <Section title="What comes across"><ul className="two plain-list"><li>Visits and page views for each day</li><li>Top pages and the pages people land on</li><li>Sources and campaigns</li><li>Countries, devices and browsers</li><li>The first 24 hours of recent stories, so new ones can be compared with your usual</li></ul></Section>
    <p className="foot">Only days before Kliqbaits' first visit are imported, so nothing is counted twice. Google Analytics counts visits by its own rules and misses people who block it, so expect a small step where the two meet. It has no heatmaps, reading depth or suspected bots to give, and bounce rate and time on site use only the visits Kliqbaits counted itself.</p></>;
}

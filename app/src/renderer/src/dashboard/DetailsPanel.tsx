import { AGENTS, agentShort } from "@shared/agents";
import { ago, fmtTok, oneLine } from "@shared/format";
import type { SessionDetails } from "@shared/dashboard";
import { contextTone, dollars, STATUS_TONE } from "./present";
import { QuestionLine } from "./QuestionLine";
import { ViewButtons } from "./ViewButtons";
import { PanelHead } from "./PanelHead";

interface Props {
  now: number;
  home: string;
  limits?: { warn: number; alert: number };
  /** Whether what it cost, and the tokens it used, are shown. */
  cost: boolean;
  tokens: boolean;
}

/** The selected session in full: what it does now, where, its model, context and cost, its last exchange. */
export function DetailsPanel({ details, ...shown }: Props & { details: SessionDetails | null }) {
  return (
    <section aria-label="Details" className="flex min-h-0 flex-col">
      <PanelHead title="Details" extra={details ? (agentShort(details.agent)) : null} actions={<ViewButtons />} />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-body leading-6">
        {details ? <Body d={details} {...shown} /> : <p className="text-faint">Select a session</p>}
      </div>
    </section>
  );
}

function Body({ d, now, home, limits, cost, tokens }: Props & { d: SessionDetails }) {
  const tone = STATUS_TONE[d.status];
  const where = home && d.cwd.startsWith(home) ? "~" + d.cwd.slice(home.length) : d.cwd;
  const opened = d.started ? new Date(d.started * 1000).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const usage = (label: string, used: string, price: number) => {
    const priced = cost && AGENTS[d.agent].priced;
    return (tokens || priced) && (
      <Line label={label}>
        {tokens && <span className="text-blue">{used}</span>}
        {priced && <span className="text-warn">{tokens && " · "}≈{dollars(price)}</span>}
      </Line>
    );
  };
  return (
    <>
      <p className="font-semibold" style={{ color: d.color }}>{d.title}</p>
      {d.question && <QuestionLine agent={d.agent} question={d.question} />}
      <Line label="Now">{<span className={tone.className}>{d.doing}</span>}</Line>
      <p><b className="text-bright">{d.name}</b><span className="text-muted">  ·  {where}</span></p>
      <Line label="Status">
        <span className={tone.className}>{d.status}</span>
        <span className="text-muted">   Window: {d.tty}   PID: {d.pid ?? "-"}   Agents: {d.subagents}</span>
      </Line>
      <Line label="Model"><span className="text-blue">{d.model || "-"}</span></Line>
      {d.context && (
        <Line label="Context">
          <span className={contextTone(d.context.percent, limits)}>
            {fmtTok(d.context.used)} / {fmtTok(d.context.window)} ({d.context.percent}%)
          </span>
          {d.context.estimated && <span className="text-faint">  · window size is an estimate</span>}
        </Line>
      )}
      {usage("Total (all history)", `${fmtTok(d.total.output)} out · ${fmtTok(d.total.tokens)} tok`, d.total.cost)}
      {d.sinceOpened && usage("Since this window opened", `${fmtTok(d.sinceOpened.output)} out`, d.sinceOpened.cost)}
      {d.agent === "claude" && usage("This 5h window", `${fmtTok(d.inWindow.output)} out`, d.inWindow.cost)}
      {opened && <p className="text-muted">Window opened: {opened} ({ago(d.started, now)} ago)</p>}
      {d.lastPrompt && (
        <>
          <p className="mt-3 font-semibold text-muted">Last prompt</p>
          <p className="text-text">{oneLine(d.lastPrompt, 400)}</p>
        </>
      )}
      {d.lastReply && (
        <>
          <p className="mt-3 font-semibold text-muted">Last reply · {ago(d.lastReply.ts, now)} ago</p>
          <p className="text-text">{oneLine(d.lastReply.text, 600)}</p>
        </>
      )}
    </>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return <p><span className="text-muted">{label}: </span>{children}</p>;
}

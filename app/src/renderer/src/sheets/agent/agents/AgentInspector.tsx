import { useState } from "react";
import { GithubChoice } from "./GithubChoice";
import { stepsGo } from "../agentModes";
import type { AgentMission } from "@shared/agent";
import { slotsLine, workerName } from "../agentState";
import { ALLY_KIND } from "../agentKinds";
import { useAgents } from "../agentsStore";
import { Icon, IconButton, PRE } from "../ui";

/** About this agent: its "Done when" checks, what it is, and the details you only need now and then (its plan, asked
 *  for in full when opened, and its instructions). */
export function AgentInspector({ agent: a }: { agent: AgentMission }) {
  const met = new Map(a.criteriaMet.map((c) => [c.criterion, c]));
  const facts: [string, string][] = [...(a.kind === ALLY_KIND ? [] : [["Type", a.kindLabel] as [string, string]]), ["Project", a.projects.join(", ")]];
  if (!a.slots.length) facts.push(["Workers", a.agents.map(workerName).join(", ")]);
  if (a.branch) facts.push(["Branch", a.branch]);
  facts.push(["Steps", `${a.round} of up to ${a.limit}`],
    ["Steps go", stepsGo(a)]);
  if (a.supervisor) facts.push(["Ally thinks with", a.supervisor]);
  return (
    <aside aria-label="About this agent" className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-bar/40 px-3 py-2 text-body">
      <div className="flex items-center justify-between">
        <span className="font-medium text-bright">About this agent</span>
        <IconButton name="close" label="Close the inspector" onClick={() => useAgents.getState().set({ inspector: false })} />
      </div>
      <div>
        <p className="mb-1 text-body font-medium text-faint">Done when</p>
        <ul aria-label="Done when" className="flex flex-col gap-1">
          {a.criteria.map((c) => {
            const seen = met.get(c);
            return (
              <li key={c} title={seen?.met ? seen.evidence : undefined} className={`flex items-start gap-1.5 ${seen?.met ? "text-ok" : "text-text"}`}>
                <span aria-label={seen?.met ? "Met" : "Not yet"} className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-border">
                  {seen?.met && <Icon name="check" className="h-2.5 w-2.5" />}
                </span>
                <span>{c}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <p className="mb-1 text-body font-medium text-faint">Details</p>
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1">
          {facts.map(([k, v]) => <Fact key={k} name={k} value={v} />)}
          {a.slots.length > 0 && <><dt className="text-muted">Sub-agents</dt><dd>{a.slots.filter((s) => !s.spare).map((s) => <div key={s.id}>{slotsLine([s])}</div>)}</dd></>}
        </dl>
      </div>
      {a.mode !== "ask" && !a.over && <GithubChoice agent={a} />}
      {a.plan && <PlanText agent={a} />}
      <details>
        <summary className="cursor-pointer text-muted hover:text-bright">Its instructions</summary>
        <pre className={`${PRE} mt-1`}>{a.instructions}</pre>
      </details>
    </aside>
  );
}

const Fact = ({ name, value }: { name: string; value: string }) => <><dt className="text-muted">{name}</dt><dd className="text-text">{value}</dd></>;

/** The planner's latest plan, asked for in full each time it is opened. */
function PlanText({ agent: a }: { agent: AgentMission }) {
  const [text, setText] = useState("Loading…");
  const plan = a.plan!;
  const load = async () => {
    const reply = await window.terminall.queries.query("agentPlan", { id: a.id });
    const r = reply.ok ? reply.result : { error: reply.error };
    setText("text" in r ? r.text : r.error);
  };
  return (
    <details onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
      <summary className="cursor-pointer text-muted hover:text-bright">
        {`The plan, from step ${plan.round}${plan.cut ? ` (its first ${plan.cut} characters were cut)` : ""}`}
      </summary>
      <pre className={`${PRE} mt-1`}>{text}</pre>
    </details>
  );
}

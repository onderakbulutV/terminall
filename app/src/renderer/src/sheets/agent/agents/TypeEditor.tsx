import { useEffect, useRef, useState, type ReactNode } from "react";
import { notify } from "../../../store/toasts";
import { call, failed } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { typePayload, type TypeEditing } from "../agentKinds";
import { WORKERS, type Worker } from "../agentState";
import { useAgents } from "../agentsStore";
import { Button, IconButton, INPUT, LABEL } from "../ui";
import { ListEditor } from "./ListEditor";
import { Select } from "../../../components/Select";
import { InfoTip } from "../../../components/InfoTip";

type Sub = TypeEditing["subs"][number];
const MAX_SUBS = 4;

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <span className={`${LABEL} flex items-center gap-1.5`}>{label}{hint && <InfoTip text={hint} label={`About ${label}`} />}</span>
    {children}
  </div>
);

const Check = ({ on, onChange, children }: { on: boolean; onChange(on: boolean): void; children: ReactNode }) => (
  <label className="flex cursor-pointer items-center gap-1.5 text-text">
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="cursor-pointer accent-accent" />
    {children}
  </label>
);

/** The type editor: for a new type, a copy, or one of yours. Saving gives it to every agent started after. */
export function TypeEditor({ start }: { start: TypeEditing }) {
  const { view, reload } = useAgentContext();
  const [e, setE] = useState<TypeEditing>(start);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => name.current?.focus(), []);
  const change = (patch: Partial<TypeEditing>) => setE((x) => ({ ...x, ...patch }));
  const setSub = (i: number, patch: Partial<Sub>) => change({ subs: e.subs.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const addSub = () => {
    if (e.subs.length >= MAX_SUBS) { notify("An agent type has at most 4 sub-agents", "warning", 4); return; }
    change({ subs: [...e.subs, { label: "", worker: "claude", instructions: "", readOnly: false, keepsPlan: false }] });
  };
  const save = async () => {
    const sent = e;
    const r = await call("agentTypeSave", { data: typePayload(sent) });
    if (failed(r)) { notify(r.error, "warning", 6); return; }
    if ("warning" in r && r.warning) notify(r.warning, "warning", 6);
    notify(`“${sent.name.trim()}” saved — choose it when you start an agent`, "information", 4);
    useAgents.getState().set({ editing: null });
    await reload();
  };

  return (
    <div aria-label={e.id ? "Edit agent type" : "New agent type"} className="flex flex-col gap-2 rounded-lg border border-accent/40 bg-panel px-3 py-3">
      <h3 className="text-heading font-semibold text-bright">{e.id ? "Edit agent type" : "New agent type"}</h3>
      <Field label="Name"><input ref={name} type="text" maxLength={80} value={e.name} placeholder="e.g. Reviewer and fixer" onChange={(x) => change({ name: x.target.value })} className={INPUT} /></Field>
      <Field label="Description (optional)"><input type="text" maxLength={300} value={e.description} placeholder="One line: what it is for" onChange={(x) => change({ description: x.target.value })} className={INPUT} /></Field>
      <Field label="Instructions" hint="Who the agent is and what it is responsible for.">
        <textarea rows={8} maxLength={view.maxInstructions || 6000} value={e.instructions} placeholder="You are a … Your responsibilities are: 1. … 2. …"
          onChange={(x) => change({ instructions: x.target.value })} className={INPUT} />
      </Field>
      <p className={`${LABEL} flex items-center gap-1.5`}>Sub-agents (optional, up to 4)
        <InfoTip text="Each keeps its own session. Without them, any session of the chosen workers takes a step." label="About sub-agents" /></p>
      {e.subs.map((sub, i) => (
        <div key={i} className="flex flex-col gap-1 rounded-md border border-border px-2 py-2">
          <div className="flex items-center gap-1">
            <input type="text" maxLength={40} value={sub.label} placeholder="Name, e.g. Reviewer" aria-label={`Sub-agent ${i + 1} name`}
              onChange={(x) => setSub(i, { label: x.target.value })} className={`${INPUT} flex-1`} />
            <Select value={sub.worker} aria-label={`Sub-agent ${i + 1} worker`} onChange={(x) => setSub(i, { worker: x.target.value as Worker })}>
              {WORKERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
            <IconButton name="close" label={`Remove sub-agent ${i + 1}`} onClick={() => change({ subs: e.subs.filter((_, j) => j !== i) })} />
          </div>
          <input type="text" maxLength={600} value={sub.instructions} placeholder="What it does, e.g. Reviews the code and lists problems"
            aria-label={`Sub-agent ${i + 1} instructions`} onChange={(x) => setSub(i, { instructions: x.target.value })} className={INPUT} />
          <Check on={sub.readOnly} onChange={(on) => setSub(i, { readOnly: on })}>Told not to change files</Check>
          {/* only one sub-agent's answer is the plan */}
          <Check on={sub.keepsPlan} onChange={(on) => change({ subs: e.subs.map((s, j) => ({ ...s, keepsPlan: j === i ? on : false })) })}>Its answer is the plan</Check>
        </div>
      ))}
      <div><Button small onClick={addSub}>+ Add a sub-agent</Button></div>
      <p className={LABEL}>Done when</p>
      <ListEditor items={e.checks} addLabel="Add a check" placeholder="e.g. Tests pass" onChange={(checks) => change({ checks })} />
      <label className="flex items-center gap-1 text-text">
        Up to <input type="number" min={1} max={30} value={e.steps} aria-label="Steps before it asks you for more" onChange={(x) => change({ steps: x.target.value })} className={`${INPUT} w-16`} /> steps, then it asks you for more.
      </label>
      <Check on={e.oneProject} onChange={(on) => change({ oneProject: on })}>Works in one project</Check>
      <Check on={e.oneBranch} onChange={(on) => change({ oneBranch: on })}>All the work that changes files goes on one branch, named after the agent</Check>
      <div className="flex gap-2">
        <Button primary onClick={() => void save()}>{e.id ? "Save changes" : "Save agent type"}</Button>
        <Button onClick={() => useAgents.getState().set({ editing: null })}>Cancel</Button>
      </div>
    </div>
  );
}

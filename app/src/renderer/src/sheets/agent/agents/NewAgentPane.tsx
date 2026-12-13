import { useEffect, useRef, useState } from "react";
import { MicButton } from "../../../voice/MicButton";
import { useDictating } from "../../../voice/useDictating";
import { useAgentContext } from "../AgentContext";
import { draftPayload, draftSummary, fieldFor, formProblem, nameFrom, projectIn, startPrivacy, withKind, type AgentDraft } from "../agentDraft";
import { useAgents } from "../agentsStore";
import { isSubmitKey } from "../requestRules";
import { Button, INPUT, Switch, useGrow } from "../ui";
import { newAgentField } from "../voiceFields";
import { NewAgentCustomize } from "./NewAgentCustomize";
import { startAgent } from "./newAgentActions";
import { Group, Row } from "./rows";
import { useKinds } from "./useKinds";

const AUTO_HELP = "Off: each step waits for your approval (recommended). On: it approves its steps and allows what its background "
  + "runs ask, within its limits; anything risky still waits for you. You can switch it at any time, under the agent's message field.";

/** A new agent: what you want, in your words, then its type, project and auto mode, a one-line summary of what will
 *  start, Customize for the rest, and Start. ⌘Enter anywhere in it starts the agent. */
export function NewAgentPane() {
  const { view, reload } = useAgentContext();
  const { kinds, kindOf } = useKinds();
  const d = useAgents((s) => s.draft);
  const creating = useAgents((s) => s.creating);
  const update = useAgents((s) => s.update);
  const [customize, setCustomize] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement | null>(null);
  const dictating = useDictating(newAgentField);
  const projects = view.agentProjects;
  useGrow(text, d?.text ?? "");
  useEffect(() => {
    if (!d) return;
    if (!kinds.some((k) => k.id === d.kind) && kinds.length) update({ kind: kinds[0].id });     // its type was deleted
    else if (!d.project && projects.length === 1) update({ project: projects[0].root });
  }, [d, kinds, projects, update]);
  useEffect(() => text.current?.focus(), []);

  const kind = d ? kindOf(d.kind) : undefined;
  if (!d || !kind) return <p className="p-4 text-body text-muted">Loading the agent types…</p>;

  const onText = (value: string) => {
    const change: Partial<AgentDraft> = { text: value };
    if (!d.projectTouched) {
      const found = projectIn(value, projects);
      if (found && found !== d.project) change.project = found;
    }
    if (!d.nameTouched) change.name = nameFrom(value);
    update(change);
  };
  const problem = !d.text.trim() || !view.supervisor ? "" : formProblem(draftPayload(d, kind), kind);
  const privacy = startPrivacy(view.supervisor, view.provider, d.ask);
  const showMissing = () => {
    const where = fieldFor(formProblem(draftPayload(d, kind), kind));
    if (where === "text") { text.current?.focus(); return; }
    if (where === "project") { pane.current?.querySelector<HTMLElement>("[data-field=project]")?.focus(); return; }
    setCustomize(true);
    requestAnimationFrame(() => pane.current?.querySelector<HTMLElement>(`[data-field=${where}] input, [data-field=${where}] button, input[data-field=${where}]`)?.focus());
  };
  const start = () => void startAgent(kind, reload);

  return (
    <div ref={pane} className="min-h-0 flex-1 overflow-y-auto"
      onKeyDown={(e) => { if (isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); start(); } }}>
      <div className="mx-auto flex max-w-2xl flex-col gap-3 px-6 py-5">
        <header>
          <h2 className="text-headline font-bold text-bright">New agent</h2>
          <p className="text-body text-muted">Say what you want done. An agent works on it through your Claude Code and Codex sessions, one step at a time.</p>
        </header>
        <div className="rounded-lg border border-border bg-panel p-2">
          <textarea ref={(el) => { text.current = el; newAgentField.box.current = el; }} rows={3} maxLength={4000} value={d.text}
            aria-label="What do you want done?" onChange={(e) => onText(e.target.value)}
            placeholder={kind.id === "product-manager"
              ? "What feature do you want? For example: in mobile-app, retry a request that got a 429 once, after its Retry-After time."
              : "What do you want done, and how will you know it's done? For example: get docs-site's tests passing on the new Node."}
            className={`w-full resize-none bg-transparent text-body text-bright outline-none placeholder:text-faint ${dictating.className}`} style={dictating.style} />
          <div className="flex justify-end"><MicButton field={newAgentField} /></div>
        </div>
        <Group>
          <Row label="Type" help={kind.about}>
            <select value={d.kind} aria-label="Agent type" onChange={(e) => { const to = kindOf(e.target.value); if (to) update(withKind(d, to)); }}
              className={`${INPUT} cursor-pointer`}>
              {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </Row>
          <Row label="Project">
            <select data-field="project" value={d.project} aria-label="Project" onChange={(e) => update({ project: e.target.value, projectTouched: true })}
              className={`${INPUT} cursor-pointer`}>
              <option value="">{projects.length ? "Choose…" : "No project is open"}</option>
              {projects.map((p) => <option key={p.root} value={p.root} title={p.label}>{p.name}</option>)}
            </select>
          </Row>
          <Row label="Auto mode" help={AUTO_HELP}>
            <Switch label="Auto mode" on={!d.ask} onChange={(on) => update({ ask: !on })} />
          </Row>
        </Group>
        <details open={customize} onToggle={(e) => setCustomize(e.currentTarget.open)}>
          <summary className="cursor-pointer text-body text-muted hover:text-bright">Customize</summary>
          <NewAgentCustomize d={d} kind={kind} />
        </details>
        {d.preparedText !== null && d.preparedText !== d.text.trim() && (
          <p className="text-body text-warn">Your text changed since the supervisor prepared this — prepare again, or start as it is.</p>
        )}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 text-body">
            <p className="text-bright">{draftSummary(d, kind, projects)}</p>
            {problem && <button type="button" onClick={showMissing} className="cursor-pointer text-left text-warn hover:underline">{problem}</button>}
            <p className={privacy.warn ? "text-warn" : "text-muted"}>{privacy.text}</p>
          </div>
          <Button primary disabled={!d.text.trim() || Boolean(problem) || !view.supervisor || creating} onClick={start}>Start</Button>
        </div>
      </div>
    </div>
  );
}

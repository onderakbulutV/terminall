import { useEffect, useRef, useState } from "react";
import type { AgentMode } from "@shared/agent";
import { useAgentContext } from "../AgentContext";
import { GITHUB_SWITCHES, githubAfter, githubOn, MODE_CHOICES } from "../agentModes";
import { draftPayload, draftSummary, fieldFor, formProblem, projectIn, startPrivacy, withKind, type AgentDraft } from "../agentDraft";
import { useAgents } from "../agentsStore";
import { isSubmitKey } from "../requestRules";
import { Button, Switch, useGrow } from "../ui";
import { newAgentField } from "../voiceFields";
import { NewAgentCustomize } from "./NewAgentCustomize";
import { startAgent } from "./newAgentActions";
import { Group, Row } from "./rows";
import { useKinds } from "./useKinds";
import { Composer } from "../../../components/Composer";
import { Select } from "../../../components/Select";
import { InfoTip } from "../../../components/InfoTip";
import { ChevronIcon } from "../../../components/icons";

const MODE_HELP = MODE_CHOICES.map((c) => `${c.label}: ${c.help}`).join(" ");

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
    if (!d.nameTouched && d.name) change.name = "";              // it was prepared from the text before
    update(change);
  };
  const problem = !d.text.trim() || !view.supervisor ? "" : formProblem(draftPayload(d, kind), kind);
  const privacy = startPrivacy(view.supervisor, d.mode);
  const summary = d.text.trim() ? draftSummary(d, kind, projects) : "";
  const showMissing = () => {
    const where = fieldFor(formProblem(draftPayload(d, kind), kind));
    if (where === "text") { text.current?.focus(); return; }
    if (where === "project") { pane.current?.querySelector<HTMLElement>("[data-field=project]")?.focus(); return; }
    setCustomize(true);
    if (where === "checks" && !d.criteria.length) update({ criteria: [""], criteriaTouched: true });          // a field to write it in
    requestAnimationFrame(() => pane.current?.querySelector<HTMLElement>(`[data-field=${where}] input, [data-field=${where}] button, input[data-field=${where}]`)?.focus());
  };
  // Start isn't off while something is missing: a click goes to it, also when it is under Customize
  const start = () => (problem ? showMissing() : void startAgent(kind, reload));

  return (
    <div ref={pane} className="min-h-0 flex-1 overflow-y-auto"
      onKeyDown={(e) => { if (isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); start(); } }}>
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-headline font-bold text-bright">New agent</h2>
          <p className="text-body text-muted">Describe a goal. Ally plans the work and checks it, and your coding agents do it step by step.</p>
        </header>
        <Composer
          boxRef={(el) => { text.current = el; newAgentField.box.current = el; }}
          value={d.text} onChange={onText} voice={newAgentField}
          label="What do you want done?" rows={3} maxLength={4000}
          placeholder={kind.id === "product-manager" ? "Describe the feature you want" : "Describe what you want done"} />
        <Group>
          <Row label="Type" help={kind.about}>
            <Select value={d.kind} aria-label="Agent type" onChange={(e) => { const to = kindOf(e.target.value); if (to) update(withKind(d, to)); }}>
              {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>
          </Row>
          <Row label="Project">
            <Select data-field="project" value={d.project} aria-label="Project" onChange={(e) => update({ project: e.target.value, projectTouched: true })}>
              <option value="">{projects.length ? "Choose a project" : "No project is open"}</option>
              {projects.map((p) => <option key={p.root} value={p.root} title={p.label}>{p.name}</option>)}
            </Select>
          </Row>
          <Row label="Steps" help={MODE_HELP}>
            <Select aria-label="How its steps go" value={d.mode} onChange={(e) => update({ mode: e.target.value as AgentMode })}>
              {MODE_CHOICES.map((c) => <option key={c.mode} value={c.mode} title={c.help}>{c.label}</option>)}
            </Select>
          </Row>
          {d.mode !== "ask" && GITHUB_SWITCHES.map((g) => (
            <Row key={g.id} label={`${g.label} without asking`} help={g.help}>
              <Switch label={g.label} on={githubOn(d.github, g.id)} onChange={(on) => update({ github: githubAfter(g.id, on) })} />
            </Row>
          ))}
        </Group>
        <details open={customize} onToggle={(e) => setCustomize(e.currentTarget.open)}>
          <summary className="-mx-2 flex h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 text-body text-muted transition-colors hover:bg-row-hover hover:text-bright [&::-webkit-details-marker]:hidden">
            <ChevronIcon open={customize} className="size-3.5" />Customize
          </summary>
          <NewAgentCustomize d={d} kind={kind} />
        </details>
        {d.preparedText !== null && d.preparedText !== d.text.trim() && (
          <p className="text-body text-warn">Your text changed since Ally prepared this — prepare again, or start as it is.</p>
        )}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1 text-body">
            {summary && (
              <p className="flex items-center gap-1.5 text-muted">
                <span className="min-w-0 truncate" title={summary}>{summary}</span>
                {!privacy.warn && <InfoTip text={privacy.text} label="What starting sends" />}
              </p>
            )}
            {problem && <button type="button" onClick={showMissing} className="cursor-pointer text-left text-warn hover:underline">{problem}</button>}
            {privacy.warn && <p className="text-warn">{privacy.text}</p>}
          </div>
          <Button primary disabled={!d.text.trim() || !view.supervisor || creating} onClick={start}>Start</Button>
        </div>
      </div>
    </div>
  );
}

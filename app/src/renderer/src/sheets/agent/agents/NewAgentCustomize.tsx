import type { AgentDraft } from "../agentDraft";
import { workerChoices } from "../agentDraft";
import type { AgentKind } from "../agentKinds";
import { useAgentModels } from "../../../settings/useAgentModels";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { Button, INPUT } from "../ui";
import { ListEditor } from "./ListEditor";
import { prepareWithAI } from "./newAgentActions";
import { Group, Row, Wide } from "./rows";

/** Customize: everything you can still change before the agent starts, from its type. */
export function NewAgentCustomize({ d, kind }: { d: AgentDraft; kind: AgentKind }) {
  const { view, reload } = useAgentContext();
  const update = useAgents((s) => s.update);
  const describing = useAgents((s) => s.describing);
  const slotted = kind.slots.length > 0;
  const { lists } = useAgentModels(!slotted);       // Grok is offered where its CLI is installed

  return (
    <div className="flex flex-col gap-1.5 pt-2">
      <Group>
        <Row label="Name">
          <input type="text" data-field="name" maxLength={80} value={d.name} aria-label="Name"
            placeholder="The agent names itself" onChange={(e) => update({ name: e.target.value, nameTouched: true })}
            className={`${INPUT} w-64`} />
        </Row>
        {slotted ? (
          <Wide label="Works through" help="Each is a part of the work with a session of its own.">
            <ul className="ml-4 list-disc text-text">
              {kind.slots.map((s) => {
                const notes = [s.upTo > 1 && `as many as the work needs, up to ${s.upTo}`, s.readOnly && "told not to change files", s.keepsPlan && "its answer is the plan"].filter(Boolean);
                return (
                  <li key={s.id}>
                    <b className="text-bright">{s.label}</b>{s.instructions && `: ${s.instructions}`}
                    {notes.length > 0 && <span className="text-muted">{` (${notes.join(", ")})`}</span>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-muted">The agent chooses who does each step, among the coding agents on this Mac.</p>
          </Wide>
        ) : (
          <Row label="Workers" help="Which kinds of session can take a step.">
            <div className="flex gap-1" data-field="workers">
              {workerChoices(lists.grok, d.agents).map(([id, label]) => {
                const on = d.agents.includes(id);
                return (
                  <button key={id} type="button" aria-pressed={on}
                    onClick={() => update({ agents: on ? d.agents.filter((a) => a !== id) : [...d.agents, id] })}
                    className={`cursor-pointer rounded-md border px-2 py-0.5 text-body ${on ? "border-accent/60 bg-accent/15 text-bright" : "border-border text-muted"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </Row>
        )}
        <Wide label="Done when" help="It finishes only when all of these are met.">
          <ListEditor field="checks" items={d.criteria} addLabel="Add a check" placeholder="For example: the tests pass"
            onChange={(criteria) => update({ criteria, criteriaTouched: true })} />
        </Wide>
        <Wide label="Limits" help="Added to every step.">
          <ListEditor items={d.constraints} addLabel="Add a limit" placeholder="For example: Don't push"
            onChange={(constraints) => update({ constraints })} />
        </Wide>
        <Row label="Steps" help="It asks you before going past this.">
          <input type="number" data-field="steps" min={1} max={30} value={d.rounds} aria-label="Steps"
            onChange={(e) => update({ rounds: e.target.value, roundsTouched: true })} className={`${INPUT} w-20`} />
        </Row>
        <Wide label="Instructions" help="Who the agent is and how it works."
          extra={<Button small onClick={() => update({ instructions: kind.prompt, instructionsTouched: false })}>Use the default</Button>}>
          <textarea rows={7} maxLength={kind.maxPrompt || 6000} value={d.instructions} aria-label="Instructions"
            onChange={(e) => update({ instructions: e.target.value, instructionsTouched: true })} className={`${INPUT} w-full`} />
        </Wide>
        <Row label="Let the supervisor read your text" help="Suggests a name, checks and limits. Your own edits stay.">
          <Button small disabled={!view.supervisor || Boolean(describing)} onClick={() => void prepareWithAI(reload)}>
            {describing ? "Preparing…" : "Fill in with AI"}
          </Button>
        </Row>
      </Group>
      {kind.oneBranch && <p className="text-body text-muted">Its work goes on one branch, which the agent names in English when it starts.</p>}
    </div>
  );
}

import type { AgentMission } from "@shared/agent";
import { autoGoesOn, dockMode, heldLine, stepOf, waitsForPlan } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { TaskCard } from "../card/TaskCard";
import { SignInLink } from "../../../settings/SignInLink";
import { ActivityLine } from "./ActivityLine";
import { AgentComposer } from "./AgentComposer";
import { StepsDock } from "./StepsDock";
import { WaitingLine } from "./WaitingLine";

/** Under the conversation, never scrolled away: the step while it waits for you (to approve it, choose its session,
 *  or allow what its run asks, with why auto mode left it for you), else one line about who has it and what it does,
 *  and the message field. Of steps that run side by side it shows what they ask, one request at a time. */
export function AgentDock({ agent, labels }: { agent: AgentMission; labels: Record<string, string> }) {
  const { view } = useAgentContext();
  const waits = waitsForPlan(agent);
  const card = waits ? null : stepOf(agent, view.cards);
  const mode = dockMode(card, autoGoesOn(agent));
  const held = heldLine(agent);
  const slotLabel = card ? labels[card.slot] ?? "" : "";
  return (
    <div className="mx-auto flex max-h-[60%] w-full max-w-[50rem] shrink-0 flex-col gap-2 overflow-y-auto px-4 pt-2 pb-4">
      {agent.signIn && (
        <p role="alert" className="text-body text-warn">{agent.signIn.message}<SignInLink signIn={agent.signIn} /></p>
      )}
      {card && mode === "decide" && (
        <div aria-label="The step that waits for you" className="flex flex-col gap-1.5">
          {held && <p role="alert" className="text-body text-warn">{held}</p>}
          <TaskCard key={card.id} card={card} compact slotLabel={slotLabel} />
        </div>
      )}
      {card && mode === "working" && <ActivityLine agent={agent} card={card} slotLabel={slotLabel} />}
      {waits && <WaitingLine agent={agent} />}
      <StepsDock key={agent.id} agent={agent} />
      <AgentComposer agent={agent} />
    </div>
  );
}

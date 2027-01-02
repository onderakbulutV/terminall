import type { AgentMission } from "@shared/agent";
import { useAgents } from "../agentsStore";
import { AgentDock } from "./AgentDock";
import { AgentHeader } from "./AgentHeader";
import { AgentInspector } from "./AgentInspector";
import { NotesBar } from "../../../notes/NotesBar";
import { Conversation } from "./Conversation";
import { HelperBar } from "./HelperBar";
import { PullBar } from "./PullBar";

/** An agent: a header (who it is, its state, where it stands, its few actions), its conversation scrolling on its own,
 *  and a dock under it that never scrolls away (the step while it waits for you, else one line about it, and the
 *  message field). The inspector (ⓘ) holds the details you only need now and then. */
export function AgentPane({ agent }: { agent: AgentMission }) {
  const inspector = useAgents((s) => s.inspector);
  const labels = Object.fromEntries(agent.slots.map((s) => [s.id, s.label]));
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AgentHeader agent={agent} />
        <PullBar agent={agent} />
        <HelperBar agent={agent} />
        <NotesBar agent={agent} />
        <Conversation agent={agent} labels={labels} />
        <AgentDock agent={agent} labels={labels} />
      </div>
      {inspector && <AgentInspector agent={agent} />}
    </div>
  );
}

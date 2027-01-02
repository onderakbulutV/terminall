import type { AgentMission } from "@shared/agent";
import { Button } from "../components/Button";
import { useAgentContext } from "../sheets/agent/AgentContext";
import { counted, notesFrom } from "./notesRows";
import { openNotes } from "./openNotes";

/** Under an agent's header while notes from its work wait for you. */
export function NotesBar({ agent }: { agent: AgentMission }) {
  const { view } = useAgentContext();
  const found = notesFrom(view.notes, agent.id);
  if (!found) return null;
  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-4 py-1.5 text-body">
      <span className="min-w-0 flex-1 truncate text-muted">Ally suggests {counted(found.count)} for the next work in {found.name}</span>
      <Button size="sm" onClick={() => openNotes(found.root)}>Review</Button>
    </div>
  );
}

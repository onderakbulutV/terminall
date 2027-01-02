import { useAgentView } from "../sheets/agent/useAgentView";
import { rowTip } from "../notes/notesRows";
import { openNotes } from "../notes/openNotes";
import { activeTab, useTabs } from "../store/tabs";
import { AgentOffNote } from "./AgentOffNote";
import { PanelHeader } from "./PanelHeader";

/** The projects in the sidebar, each with how many notes Ally suggests for it; the one chosen opens in the Notes tab. */
export function NotesPanel() {
  const { view } = useAgentView(2000);
  const shown = useTabs((s) => activeTab(s));
  const root = shown?.kind === "view" && shown.view?.kind === "notes" ? shown.view.args.root : "";
  return (
    <>
      <PanelHeader title="Notes" />
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {view && !view.enabled && <AgentOffNote />}
        {view?.enabled && !view.notes.length && <p className="px-2 text-body text-muted">No projects yet. Add a workspace, and its notes show here.</p>}
        {view?.enabled && view.notes.map((r) => (
          <button key={r.root} type="button" title={rowTip(r)} aria-current={r.root === root ? "page" : undefined} onClick={() => openNotes(r.root)}
            className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left ${r.root === root ? "bg-accent/15" : "hover:bg-row-hover"}`}>
            <span className={`min-w-0 flex-1 truncate text-title ${r.kept || r.suggestions.length ? "text-text" : "text-muted"}`}>{r.name}</span>
            {r.suggestions.length > 0 && (
              <span aria-label={`${r.suggestions.length} suggested`} className="shrink-0 rounded-full bg-accent/15 px-2 text-body tabular-nums text-accent">{r.suggestions.length}</span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}

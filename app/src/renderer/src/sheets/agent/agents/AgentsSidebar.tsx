import { navRow, type Tone } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { IconButton } from "../ui";

export const TONE_DOT: Record<Tone, string> = { attention: "bg-warn", active: "bg-accent", ok: "bg-ok", error: "bg-err", idle: "bg-faint" };

const choose = (id: string) => useAgents.getState().set({ selected: id });

/** The agents, each with a dot, its name and a short state (those waiting for you marked); New agent at the top and
 *  Agent types at the bottom. The arrows move through the list. */
export function AgentsSidebar({ selected }: { selected: string }) {
  const { view } = useAgentContext();
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-agent-row]")];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    next.focus();
    next.click();
  };
  return (
    <nav aria-label="Agents" className="flex min-h-0 flex-col border-r border-border bg-bar/40">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-xs font-medium text-bright">Agents</span>
        <IconButton name="plus" label="New agent" pressed={selected === "new"} onClick={() => choose("new")} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5" onKeyDown={onKey}>
        {view.agents.map((a) => {
          const r = navRow(a, view.cards);
          return (
            <button key={a.id} type="button" data-agent-row aria-current={a.id === selected ? "page" : undefined}
              title={`${r.name} — ${r.label}\n${r.line}`} onClick={() => choose(a.id)}
              className={`flex w-full cursor-pointer flex-col rounded-md px-2 py-1.5 text-left text-xs ${a.id === selected ? "bg-accent/15" : "hover:bg-row-hover"}`}>
              <span className="flex w-full items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[r.tone]}`} />
                <span className="min-w-0 flex-1 truncate text-bright">{r.name}</span>
                {r.need && <span className="shrink-0 rounded-full bg-warn/15 px-1.5 text-[10px] text-warn">{r.label}</span>}
              </span>
              <span className="w-full truncate pl-3.5 text-[11px] text-muted">{r.need ? r.line : `${r.label} · ${r.line}`}</span>
            </button>
          );
        })}
        {!view.agents.length && <p className="px-2 py-1 text-xs text-muted">No agents yet.</p>}
      </div>
      <div className="border-t border-border p-1.5">
        <button type="button" aria-current={selected === "types" ? "page" : undefined} onClick={() => choose("types")}
          className={`w-full cursor-pointer rounded-md px-2 py-1 text-left text-xs ${selected === "types" ? "bg-accent/15 text-bright" : "text-muted hover:bg-row-hover hover:text-bright"}`}>
          Agent types
        </button>
      </div>
    </nav>
  );
}

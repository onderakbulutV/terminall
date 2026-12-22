import type { AgentMission } from "@shared/agent";
import { helperChips } from "./helperRow";
import type { ChipTone } from "./pullRow";

const TONE: Record<ChipTone, string> = {
  ok: "bg-ok/15 text-ok", warn: "bg-warn/15 text-warn", err: "bg-err/15 text-err", muted: "bg-row-hover text-muted",
};

/** Under an agent's header while its round has read-only helpers: who reads beside the step, and how each stands. */
export function HelperBar({ agent: a }: { agent: AgentMission }) {
  if (!a.helpers.length) return null;
  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-4 py-1.5 text-body">
      <span className="shrink-0 text-muted" title="They read a copy of the branch's last commit at the same time as the step, and may only read">
        Beside round {a.helpers[0].round}
      </span>
      {helperChips(a.helpers).map((c) => (
        <span key={c.key} title={c.title} className={`flex min-w-0 shrink items-center gap-1.5 rounded-full px-2 py-0.5 leading-none font-medium ${TONE[c.tone]}`}>
          <span className="truncate">{c.label}</span>
        </span>
      ))}
    </div>
  );
}

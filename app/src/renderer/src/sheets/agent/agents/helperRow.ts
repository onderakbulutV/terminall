// What the row of an agent's read-only helpers says, without the DOM: one chip each.
import type { AgentHelper } from "@shared/agent";
import type { ChipTone } from "./pullRow";

const WORKER: Record<AgentHelper["worker"], string> = { claude: "Claude Code", codex: "Codex" };
const STATE: Record<AgentHelper["state"], [string, ChipTone]> = {
  starting: ["starting", "muted"], running: ["reading", "warn"], done: ["answered", "ok"], failed: ["no answer", "err"],
};

export function helperChips(helpers: readonly AgentHelper[]): { key: string; label: string; tone: ChipTone; title: string }[] {
  return helpers.map((h, i) => {
    const [state, tone] = STATE[h.state];
    return { key: `${h.slot}-${i}`, label: `${h.label} · ${state}`, tone,
      title: `${h.label} (${WORKER[h.worker]}, read-only): ${h.goal}${h.note ? `. ${h.note}` : ""}` };
  });
}

// What the row of an agent's read-only helpers says, without the DOM: one chip each.
import { agentName } from "@shared/agents";
import type { AgentHelper } from "@shared/agent";
import type { ChipTone } from "./pullRow";

const STATE: Record<AgentHelper["state"], [string, ChipTone]> = {
  starting: ["starting", "muted"], running: ["reading", "warn"], done: ["answered", "ok"], failed: ["no answer", "err"],
};

export function helperChips(helpers: readonly AgentHelper[]): { key: string; label: string; tone: ChipTone; title: string }[] {
  return helpers.map((h, i) => {
    const [state, tone] = STATE[h.state];
    return { key: `${h.slot}-${i}`, label: `${h.label} · ${state}`, tone,
      title: `${h.label} (${agentName(h.worker)}, read-only): ${h.goal}${h.note ? `. ${h.note}` : ""}` };
  });
}

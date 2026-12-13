// General Agent Chat's calls from the page: each answers with its result or { error }, also when the call itself
// couldn't be made, so a caller only ever shows the error it gets.
import type { AgentActionArgs, AgentActionKind, AgentActionResult } from "@shared/agent";
import { notify } from "../../store/toasts";

/** Calls `kind` with `args`; a call that throws comes back as { error } in plain words. */
export async function call<K extends AgentActionKind>(kind: K, args: AgentActionArgs<K>): Promise<AgentActionResult<K> | { error: string }> {
  try {
    const run = window.terminall.agent[kind] as (a: AgentActionArgs<K>) => Promise<AgentActionResult<K>>;
    return await run(args);
  } catch {
    return { error: "terminALL couldn't do that just now — try again." };
  }
}

/** Whether an answer is an error. */
export const failed = (r: unknown): r is { error: string } =>
  typeof r === "object" && r !== null && typeof (r as { error?: unknown }).error === "string" && Boolean((r as { error: string }).error);

/** Shows an answer's error, if it has one, and says whether it had. */
export function warnIf(r: unknown, seconds = 5): boolean {
  if (!failed(r)) return false;
  notify(r.error, "warning", seconds);
  return true;
}

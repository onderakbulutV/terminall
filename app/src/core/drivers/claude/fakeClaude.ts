import type { StartQuery } from "./claudeEngine";

/** A stand-in for Claude Code's SDK: it answers each message, asking to run a command when told to, and saying the
 *  plan's window is nearly used up when the message starts with "busy". */
export function fakeClaude(): { start: StartQuery; options: Record<string, unknown>[] } {
  const options: Record<string, unknown>[] = [];
  const start: StartQuery = ({ prompt, options: o }) => {
    options.push(o);
    const canUseTool = o.canUseTool as (t: string, i: Record<string, unknown>, x: { signal: AbortSignal }) => Promise<{ behavior: string }>;
    async function* run() {
      yield { type: "system", subtype: "init", session_id: "s-1", model: "claude-opus-5-5", parent_tool_use_id: null };
      for await (const m of prompt) {
        const text = String((m as { message: { content: string } }).message.content);
        if (text.startsWith("busy")) {                   // the plan's window is nearly used up
          yield { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.91,
            resetsAt: 1_800_000_000 }, uuid: "u-1", session_id: "s-1" };
        }
        const said = text.startsWith("run")
          ? (await canUseTool("Bash", { command: "npm test" }, { signal: new AbortController().signal })).behavior : `echo ${text}`;
        yield { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: said }] } };
        yield { type: "result", subtype: "success", is_error: false, result: said };
      }
    }
    const it = run();
    return Object.assign(it, { interrupt: async () => undefined, close: () => void it.return(undefined) });
  };
  return { start, options };
}

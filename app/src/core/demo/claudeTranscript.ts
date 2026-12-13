// Writes a made-up Claude Code transcript, line by line, in Claude Code's own compact JSON format.

/** A time (seconds) as Claude Code and Codex write it: ISO 8601 in UTC. */
export const iso = (ts: number): string => new Date(ts * 1000).toISOString();

const line = (record: object): string => JSON.stringify(record);

export interface ToolOptions {
  done?: boolean;      // false: still running (no result yet)
  error?: boolean;
  took?: number;       // seconds until its result
  output?: string;
}

export class ClaudeTranscript {
  readonly lines: string[];
  private n = 0;

  constructor(private readonly cwd: string, private readonly model: string, title: string) {
    this.lines = [line({ type: "ai-title", aiTitle: title })];
  }

  prompt(ts: number, text: string): void {
    this.lines.push(line({ type: "user", timestamp: iso(ts), cwd: this.cwd, message: { role: "user", content: text } }));
  }

  /** A tool call; `context`: the tokens in context when it was made. */
  tool(ts: number, name: string, input: object, context: number, options: ToolOptions = {}): void {
    const { done = true, error = false, took = 4, output = "" } = options;
    this.n += 1;
    const id = `toolu_${this.n}`;
    this.assistant(ts, [{ type: "tool_use", id, name, input }], "tool_use", context);
    if (!done) return;
    this.lines.push(line({ type: "user", timestamp: iso(ts + took), cwd: this.cwd, message: {
      role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: error, content: output }] } }));
  }

  reply(ts: number, text: string, context: number): void {
    this.assistant(ts, [{ type: "text", text }], "end_turn", context);
  }

  private assistant(ts: number, content: object[], stop: string, context: number): void {
    this.n += 1;
    const usage = { input_tokens: 6, cache_read_input_tokens: context - 2000, cache_creation_input_tokens: 1994,
      output_tokens: 900 + 260 * this.n };
    this.lines.push(line({ type: "assistant", timestamp: iso(ts), cwd: this.cwd, message: {
      id: `msg_${this.n}`, model: this.model, stop_reason: stop, content, usage } }));
  }
}

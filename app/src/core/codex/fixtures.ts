// Synthetic Codex rollouts for tests, shaped like the ones Codex 0.173 writes (paginated) and older ones
// (legacy). No real rollouts, paths or names.
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const T0 = "2026-12-02T10:00:";

/** One rollout line in Codex's compact JSON format (the parser's quick filter relies on it). */
export function line(sec: number, type: string, payload: object): string {
  return JSON.stringify({ timestamp: `${T0}${String(sec).padStart(2, "0")}.000Z`, type, payload });
}

export const event = (sec: number, payload: object) => line(sec, "event_msg", payload);

export const item = (sec: number, it: object) =>
  event(sec, { type: "item_completed", thread_id: "t-1", turn_id: "u-1", item: it });

export function usage(out: number, total: number, reasoning = 0) {
  return { input_tokens: total - out, cached_input_tokens: 0, cache_write_input_tokens: 0,
    output_tokens: out, reasoning_output_tokens: reasoning, total_tokens: total };
}

export const PAGINATED = [
  line(0, "session_meta", { id: "t-1", cwd: "/tmp/proj", cli_version: "0.173.0", history_mode: "paginated",
    originator: "codex-tui", source: "cli" }),
  line(0, "world_state", { full: true, state: {} }),
  event(1, { type: "task_started", turn_id: "u-1", model_context_window: 400000 }),
  line(1, "turn_context", { turn_id: "u-1", cwd: "/tmp/proj", model: "gpt-test", approval_policy: "on-request" }),
  item(1, { type: "UserMessage", id: "m1", content: [{ type: "text", text: "Fix the login bug" }] }),
  item(2, { type: "AgentMessage", id: "m2", content: [{ type: "Text", text: "Looking at it." }], phase: "commentary" }),
  line(3, "response_item", { type: "custom_tool_call", call_id: "c1", name: "exec", status: "completed",
    input: 'text(await tools.exec_command({cmd:"pytest -q tests/test_login.py"}));' }),
  line(9, "response_item", { type: "custom_tool_call_output", call_id: "c1", output: [] }),
  item(9, { type: "CommandExecution", id: "x1", command: ["/bin/zsh", "-lc", "pytest -q tests/test_login.py"],
    cwd: "file:///tmp/proj", parsed_cmd: [{ type: "unknown", cmd: "pytest -q tests/test_login.py" }],
    status: "failed", exit_code: 1, duration: { secs: 6, nanos: 0 } }),
  item(10, { type: "CommandExecution", id: "x2", command: ["/bin/zsh", "-lc", "sed -n 1,40p app/login.py"],
    cwd: "file:///tmp/proj", parsed_cmd: [{ type: "read", cmd: "sed -n 1,40p app/login.py", name: "login.py", path: "app/login.py" }],
    status: "completed", exit_code: 0, duration: { secs: 0, nanos: 5000 } }),
  item(12, { type: "FileChange", id: "f1", status: "completed",
    changes: { "/tmp/proj/app/login.py": { type: "update", unified_diff: "@@ -1 +1 @@\n-a\n+b\n" },
      "/tmp/proj/tests/test_new.py": { type: "add", unified_diff: "+x\n" } } }),
  item(13, { type: "Extension", id: "w1", kind: "web_search", query: "flask login session", results: [] }),
  line(14, "token_usage_record", { response_id: "r1", usage: usage(120, 30000) }),
  event(14, { type: "token_count", info: { total_token_usage: usage(120, 30000),
    last_token_usage: usage(120, 30000, 20), model_context_window: 400000 },
  rate_limits: { primary: { used_percent: 12.0, window_minutes: 300, resets_at: 1796224079 },
    secondary: { used_percent: 3.5, window_minutes: 10080, resets_at: 1796810879 }, plan_type: "plus" } }),
  item(15, { type: "AgentMessage", id: "m3", content: [{ type: "Text", text: "Fixed." }], phase: "final_answer" }),
  line(15, "token_usage_record", { response_id: "r2", usage: usage(30, 31000) }),
  event(15, { type: "task_complete", turn_id: "u-1", last_agent_message: "Fixed." }),
];

export const T1 = "00000000-0000-7000-8000-00000000aaa1";
export const T2 = "00000000-0000-7000-8000-00000000aaa2";

/** Writes a rollout for thread `tid` in Codex's folder `home`, and marks it opened by a codex process at
 *  `attached` (now by default). */
export function writeRollout(home: string, tid: string, lines: string[], cwd = "/tmp/proj", attached?: number): string {
  const folder = join(home, "sessions", "2026", "12", "02");
  mkdirSync(folder, { recursive: true });
  const text = lines.join("\n").replaceAll('"t-1"', `"${tid}"`).replaceAll("/tmp/proj", cwd);
  const path = join(folder, `rollout-2026-12-02T13-10-53-${tid}.jsonl`);
  writeFileSync(path, text + "\n");
  const refs = join(home, "tui-thread-reference-capabilities");
  mkdirSync(refs, { recursive: true });
  writeFileSync(join(refs, tid), "");
  const t = attached ?? Date.now() / 1000;
  utimesSync(join(refs, tid), t, t);
  return path;
}

/** Writes Codex's thread titles (session_index.jsonl). */
export function writeNames(home: string, names: Record<string, string>): void {
  const lines = Object.entries(names).map(([id, name]) => JSON.stringify({ id, thread_name: name }));
  writeFileSync(join(home, "session_index.jsonl"), lines.join("\n") + "\n");
}

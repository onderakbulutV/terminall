// The demo's Codex thread in the API repository: it wrote a CSV export and is running the whole test suite now.
// Written as Codex 0.173 writes a rollout; a little later it finishes the run (finishCodexTurn).
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { iso } from "./claudeTranscript";
import { CSV_FAILURE } from "./texts";

export const CODEX_PID = 51004;
export const CODEX_TTY = "ttys006";
export const CODEX_THREAD = "00000000-0000-7000-8000-000000000004";
/** Seconds before the demo started that its codex process started. */
export const CODEX_UPTIME = 2400;
/** Seconds into the demo when its Codex session finishes running the tests. */
export const CODEX_FINISHES_AFTER = 30;

const line = (ts: number, type: string, payload: object): string => JSON.stringify({ timestamp: iso(ts), type, payload });
const item = (ts: number, it: object) => line(ts, "event_msg", { type: "item_completed", item: it });
const usage = (ts: number, id: string, out: number, total: number) =>
  line(ts, "token_usage_record", { response_id: id, usage: { output_tokens: out, total_tokens: total } });

function testRun(ts: number, cwd: string, failed: boolean, secs: number): string {
  const cmd = "pytest -q tests/test_orders.py";
  return item(ts, { type: "CommandExecution", command: ["zsh", "-lc", cmd], cwd, parsed_cmd: [{ type: "unknown", cmd }],
    status: failed ? "failed" : "completed", exit_code: failed ? 1 : 0, duration: { secs, nanos: 0 },
    ...(failed ? { aggregated_output: CSV_FAILURE } : {}) });
}

function rolloutLines(now: number, cwd: string): string[] {
  const limits = { primary: { used_percent: 18.0, window_minutes: 300, resets_at: Math.trunc(now + 9000) },
    secondary: { used_percent: 6.0, window_minutes: 10080, resets_at: Math.trunc(now + 400000) }, plan_type: "plus" };
  return [
    line(now - 2300, "session_meta", { id: CODEX_THREAD, cwd, cli_version: "0.173.0", history_mode: "paginated",
      originator: "codex-tui" }),
    line(now - 2300, "event_msg", { type: "task_started", model_context_window: 400000 }),
    line(now - 2300, "turn_context", { cwd, model: "gpt-5-codex", approval_policy: "on-request" }),
    item(now - 2300, { type: "UserMessage", content: [{ type: "text", text: "Add a CSV export to the orders endpoint" }] }),
    item(now - 2290, { type: "CommandExecution", command: ["zsh", "-lc", "sed -n 1,80p app/orders.py"], cwd,
      parsed_cmd: [{ type: "read", path: "app/orders.py" }], status: "completed", exit_code: 0,
      duration: { secs: 0, nanos: 20_000_000 } }),
    item(now - 2200, { type: "FileChange", status: "completed", changes: {
      [join(cwd, "app", "orders.py")]: { type: "update" }, [join(cwd, "app", "export.py")]: { type: "add" } } }),
    testRun(now - 2172, cwd, true, 9),
    testRun(now - 2150, cwd, false, 14),
    usage(now - 2100, "r1", 2400, 61000),
    item(now - 2100, { type: "AgentMessage", content: [{ type: "Text", text:
      "`GET /orders?format=csv` now returns a CSV file; the tests cover an empty and a full list." }] }),
    line(now - 2100, "event_msg", { type: "token_count", info: { last_token_usage: { output_tokens: 2400,
      total_tokens: 61000 }, model_context_window: 400000 }, rate_limits: limits }),
    line(now - 2100, "event_msg", { type: "task_complete" }),
    line(now - 60, "event_msg", { type: "task_started", model_context_window: 400000 }),
    item(now - 60, { type: "UserMessage", content: [{ type: "text", text: "Run the whole test suite" }] }),
    line(now - 50, "response_item", { type: "custom_tool_call", call_id: "c2", name: "exec", status: "completed",
      input: 'text(await tools.exec_command({cmd:"pytest -q"}));' }),
  ];
}

/** Writes the thread's rollout and title into Codex's folder `home` and returns the rollout's path. */
export function writeCodexThread(home: string, now: number, cwd: string): string {
  const folder = join(home, "sessions", "2026", "01", "01");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `rollout-2026-01-01T00-00-00-${CODEX_THREAD}.jsonl`);
  writeFileSync(path, rolloutLines(now, cwd).join("\n") + "\n");
  writeFileSync(join(home, "session_index.jsonl"), JSON.stringify({ id: CODEX_THREAD, thread_name: "CSV export for orders" }) + "\n");
  return path;
}

/** The running turn ends: the tests passed. */
export function finishCodexTurn(rollout: string, now: number): void {
  appendFileSync(rollout, [
    item(now, { type: "AgentMessage", content: [{ type: "Text", text: "All 112 tests pass." }] }),
    line(now, "event_msg", { type: "task_complete" }),
  ].join("\n") + "\n");
}

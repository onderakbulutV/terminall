// Background runs: a coding agent working on one card without a window. events.ts has the interface and the events
// every agent's run reports; each adapter (claude.ts, codex.ts) speaks one agent's protocol over a ProcessRun.
export * from "./events";
export { RunError } from "./errors";
export { ClaudeRun, changeDetail } from "./claude";
export { CodexRun } from "./codex";
export { DemoRun, FakeRun, DEMO_PACE, DEMO_PLAN, simReport, type DemoOptions, type Schedule } from "./fake";
export { ProcessRun, TIMING, type RunSystem, type Spawn, type Timing } from "./processRun";
export { agentRunner, demoRunner, Runner, BINARIES, CHECK_EVERY, type RunFactory } from "./runner";
export { realSystem } from "./system";

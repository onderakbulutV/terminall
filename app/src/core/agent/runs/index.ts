// Background runs: a coding agent working on one card without a window. events.ts has the interface and the events
// every agent's run reports; a DriverRun turns an agent driver's events into them, over a ProcessRun.
export * from "./events";
export { RunError } from "./errors";
export { DriverRun, type RunAgent } from "./driverRun";
export { DemoRun, FakeRun, DEMO_PACE, DEMO_PLAN, simReport, type DemoOptions, type Schedule } from "./fake";
export { ProcessRun, TIMING, type RunSystem, type Spawn, type Timing } from "./processRun";
export { agentRunner, demoRunner, Runner, BINARIES, CHECK_EVERY, type Executables, type RunFactory } from "./runner";
export { realSystem } from "./system";

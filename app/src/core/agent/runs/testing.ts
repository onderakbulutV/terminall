// Helpers for the background-run tests: an event recorder, a system that starts nothing, and polling.
import { expect } from "vitest";
import type { EventSink, RunEvent } from "./events";
import type { RunSystem } from "./processRun";

/** Records a run's events. */
export class Recorder {
  events: RunEvent[] = [];
  readonly sink: EventSink = (event) => {
    this.events.push(event);
  };

  of<T extends RunEvent["type"]>(type: T): Extract<RunEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
  }
}

/** A system in which nothing can be started or listed: for runs whose agent is a stand-in. */
export const NO_SYSTEM: RunSystem = {
  spawn: () => {
    throw new Error("no processes in this test");
  },
  findCli: (name) => `/usr/local/bin/${name}`,
  env: () => ({}),
  isDir: () => true,
  processes: {
    list: async () => null,
    kill: () => {
      throw new Error("no processes in this test");
    },
  },
  watchdog: () => undefined,
  home: "/Users/me",
};

export const sleep = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Waits until `condition` holds (a run reports from its own callbacks: poll instead of sleeping blindly). */
export async function waitUntil(condition: () => unknown, timeout = 5): Promise<void> {
  for (let i = 0; i < timeout / 0.02; i++) {
    if (condition()) return;
    await sleep(0.02);
  }
  expect(condition()).toBeTruthy();
}

/** Whether a process is alive. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Ends a stray test process (a negative pid: a process group), if it is still there. */
export function end(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // gone already
  }
}

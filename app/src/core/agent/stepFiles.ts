// A step longer than the step limit (Settings › Agents), once the supervisor was asked to shorten it, is written whole
// to a file outside the project, and the session gets a short prompt that points to it. Kept next to the window's
// settings (agent-steps/), and a file is removed a month after it was written. An agent's plan is written there too,
// whole, for every later step to read.
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SECTION_TITLES } from "./drafts";
import { taskSize, type Task } from "./protocol";
import { cpSlice } from "./text";

export interface StepFiles {
  /** Writes `text` as `name` and returns the file's full path. Throws when it can't. */
  write(name: string, text: string): string;
}

const KEEP_MS = 30 * 24 * 3600 * 1000;
const GOAL_SHOWN = 400;   // characters of the goal the short prompt keeps

/** Step files in `dir`, made when the first one is written; files older than a month are removed then. */
export function diskStepFiles(dir: string, now: () => number = Date.now): StepFiles {
  return {
    write(name, text) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      for (const old of readdirSync(dir)) {
        const path = join(dir, old);
        try {
          if (old.endsWith(".md") && now() - statSync(path).mtimeMs > KEEP_MS) rmSync(path, { force: true });
        } catch { /* removed by someone else meanwhile */ }
      }
      const path = join(dir, name);
      writeFileSync(path, text, { mode: 0o600 });
      return path;
    },
  };
}

/** The file's name for an agent's step: "agent-3-round-4.md", with the step's id when several run side by side. */
export const stepFileName = (agentId: string, round: number, step = ""): string =>
  `${(agentId.match(/[A-Za-z0-9-]+/g) ?? ["agent"]).join("-")}-round-${round}${step ? `-${step}` : ""}.md`;

/** The file's name for an agent's plan: "agent-3-plan-round-2.md". */
export const planFileName = (agentId: string, round: number): string =>
  stepFileName(agentId, round).replace(/-round-/, "-plan-round-");

/** The whole plan, as its file holds it. */
export const planFileText = (agentName: string, round: number, plan: string): string =>
  `# The plan of the agent “${agentName}”, from round ${round}\n\n${plan.trim()}\n`;

/** The whole step, as the file holds it. */
export function stepFileText(agentName: string, round: number, task: Task): string {
  const lines = [`# Step ${round} of the agent “${agentName}”`, "", `Project: ${task.project}`, "", `## ${SECTION_TITLES.goal}`, "", task.goal];
  for (const key of ["changes", "constraints", "acceptance"] as const) {
    if (task[key].length) lines.push("", `## ${SECTION_TITLES[key]}`, "", ...task[key].map((x, n) => `${n + 1}. ${x}`));
  }
  return lines.join("\n") + "\n";
}

/** The short step sent in its place: the start of its goal and where the whole step is. */
export function pointerTask(task: Task, path: string): Task {
  const goal = [...task.goal].length > GOAL_SHOWN ? `${cpSlice(task.goal, 0, GOAL_SHOWN).trimEnd()}…` : task.goal;
  return {
    ...task,
    goal: `${goal} The whole step (${taskSize(task)} characters) is in the file ${path}: read it first and follow it.`,
    changes: [], constraints: [],
    acceptance: ["Everything the file's acceptance criteria ask for."],
  };
}

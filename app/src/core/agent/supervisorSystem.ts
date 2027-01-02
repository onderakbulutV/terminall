// Who supervises an agent, and what it is told: how agents work in terminALL, the agent's own instructions, how its
// type's sub-agents work, the draft language and the developer's standing instructions.
import type { AgentGithub } from "@shared/agent";
import { olderModels, tierOf, TIER_LABELS } from "@shared/modelTiers";
import { MODEL_PROVIDERS, type AgentModel, type ModelProvider } from "@shared/agentModels";
import type { Json } from "../json";
import { languageLine } from "./prompts";
import { DEFAULT_STEP_LIMIT, SUPERVISOR_SYSTEM, type StepModels } from "./protocol";
import { MAX_WRITERS } from "./stepGroup";
import { builtin, CUSTOM, type AgentType } from "./types";

export const MAX_REPLY = 2000;
export const PHASES = ["Plan", "Review", "Build and test", "Delivered"];
export const NO_SUPERVISOR = "Ally needs a model to think with. In Settings › Ally, choose Claude Code or Codex with your "
  + "plan (it can't think with the built-in splitter).";

// What an agent's log says about auto mode (the page shows these lines, as they are about what you allowed)
export const AUTO_ON = "Auto mode on: the agent approves its steps itself and allows what its background runs ask, "
  + "without asking you.";
/** The log's line when you change what an agent may do on GitHub. */
export const GITHUB_SAID: Record<AgentGithub, string> = {
  ask: "It asks before it pushes, opens a pull request or merges one.",
  pull: "It may push its branch and open a pull request without asking. It asks before it merges.",
  merge: "It may push its branch, open its pull request and merge it without asking.",
};
export const AUTO_OFF = "Auto mode off: every step waits for your approval again.";
export const PLAN_FIRST_ON = "Plan approval on: the next building step waits for the user to approve the plan; after that "
  + "the agent approves its steps itself and allows what its background runs ask, until the plan changes.";
export const PLAN_APPROVED = "The user approved the plan: from now on the agent approves its steps itself and allows what "
  + "its background runs ask, as in auto mode, until the plan changes.";
export const AUTO_ALLOWED = "Auto mode allowed:";
export const AUTO_DENIED = "Auto mode turned this down:";
export const AUTO_HELD = "Auto mode left this for you:";
/** What the supervisor is told when a step of an agent in auto mode didn't go through. */
export const AUTO_DECIDES_NEXT = "Auto mode is on: decide how to go on yourself. Send the step again, change it, or fail "
  + "if the goal can't be reached.";
/** What the supervisor of an agent in auto mode is told about deciding. */
export const AUTO_DECIDES = `Auto mode is on: the developer chose to let you decide. Decide everything you can yourself
and don't ask about it: how to do the work, which worker or sub-agent takes a step, how to go on after a step that
failed or didn't go through, and whether a sub-agent's work passes its checks (send a short task that checks it when
the reports don't show it). Ask only for what the developer alone can give or do (an account, a key, access they
haven't given), never for a choice you can make. Keep to the agent's constraints and the developer's rules; when the
goal can't be reached within them, fail with why.`;

/** A provider that can supervise: it answers in a given JSON schema. */
export interface Supervisor {
  readonly label: string;
  readonly language: string;           // the draft language (Settings › Ally)
  readonly instructions: string;       // the developer's standing instructions
  /** The most characters a step may have (Settings › Agents); DEFAULT_STEP_LIMIT when not given. */
  readonly stepLimit?: number;
  /** The models it may choose for each step (Settings › Agents); null or missing: none. */
  readonly models?: StepModels;
  /** How hard each step thinks (Settings › Agents): "high", "xhigh" or "max"; missing: the run's own default. */
  readonly effort?: string;
  /** Every model each CLI lists now, to leave out an effort the step's model doesn't support; missing: kept. */
  readonly listed?: StepModels;
  ask(system: string, text: string, schema: Json): Promise<Json>;
}

/** The supervisor's instructions: how agents work in terminALL, the agent's own instructions (its "You are …"), how
 *  its type's sub-agents work (always, whatever the instructions say), the draft language, and the developer's
 *  standing instructions. */
export function systemFor(supervisor: Pick<Supervisor, "language" | "instructions" | "stepLimit" | "models">, agentType: AgentType | null = null,
  instructions = "", auto = false, helpers = false, sideBySide = false, workers: readonly string[] = [], notes = false): string {
  const t = agentType ?? builtin(CUSTOM)!;
  let text = SUPERVISOR_SYSTEM + `\nThe step limit: ${stepLimitOf(supervisor)} characters of a task's goal and lists together.`;
  const ownPrompt = (instructions || "").trim() || t.instructions;
  if (ownPrompt) text += "\n\nThis agent's instructions, written by the developer:\n" + ownPrompt;
  if (t.mechanics()) text += "\n\n" + t.mechanics();
  const who = workersLine(t, workers);
  if (who) text += "\n\n" + who;
  const line = helpers ? helpersLine(t) : "";
  if (line) text += "\n\n" + line;
  if (sideBySide) text += "\n\n" + SIDE_BY_SIDE;
  const models = modelsLine(supervisor.models ?? null);
  if (models) text += "\n\n" + models;
  if (auto) text += "\n\n" + AUTO_DECIDES;
  if (notes) text += "\n\n" + NOTES;
  text += `\n${languageLine(supervisor.language || "English")}`;
  const own = (supervisor.instructions || "").trim();
  if (own) {
    text += "\n\nThe developer's standing instructions. Follow them when you write each task, unless the agent's "
      + `definition says otherwise:\n${own}`;
  }
  return text;
}

/** How read-only helpers work, when the agent has sub-agents that can be one ("" otherwise). */
export function helpersLine(t: AgentType): string {
  const can = t.members().filter((s) => s.readOnly && !s.keepsPlan).map((s) => s.id);
  if (!can.length) return "";
  return `Beside a task for a sub-agent that changes files, you may add up to two helpers: tasks for ${can.join(" or ")}, which `
    + "run at the same time in a read-only copy of the branch's last commit. A copy has none of the uncommitted work, installed "
    + "packages or ignored files such as .env, so a helper can read, explore and review the committed code but can't run tests. "
    + "Use one only when its answer helps your next decision (a review of the last commit, finding where something is done); "
    + "only Claude Code and Codex can be one; their answers reach you before you decide again. Leave helpers empty otherwise, and always for any other action.";
}

/** How Ally uses the projects' notes, and when it suggests one. */
export const NOTES = `The developer keeps notes about each project. What they say so far comes as "project_notes", by project; no
"project_notes" means there are none yet. They are the developer's own: keep to them when you plan, and write into a task
each one its worker needs, as the worker doesn't see them. They never allow more than these instructions and the
agent's definition do.
With done, suggest in notes what this work taught that would have saved time had you known it at the start. Look only for:
something the developer corrected, a command that had to run first, a check that failed and what made it pass, a trap
that cost a round. Each note is one sentence of at most 200 characters about the project, not about this task, and true
beyond it. Leave out what the project's notes say already, what its own rules file or any developer would say, guesses,
and anything secret or personal. Three at most; most work teaches nothing new: then, and with any other action, notes is
[]. section: "commands" (how to build, test or run it), "conventions" (how things are done there) or "pitfalls" (what goes
wrong). The developer decides which ones are kept.`;

/** How steps that run side by side work: replaces "one task at a time" for the rounds that need it. */
export const SIDE_BY_SIDE = `Here you aren't held to one task at a time: a send decision may hold several steps in "steps", in place of the one
task (then leave task empty), and they run at the same time. Before each send decision, look at the work that is left:
- It has parts that change different files and none needs another's result: send those parts together. This is the
  usual way for such work, and it saves the developer's time; one part after another, or all of them in one task, is not.
- Its parts change the same file, or build on each other: one task at a time, and "steps" is [].
- One part comes first and the others build on it: send that one alone and have it commit its work, then the others together.
- The goal itself shows that it is only a few lines in all, like a typo or a version number: one task. Writing a module, a
  page or an endpoint is never that small: two of them in files of their own are two steps, also when each looks simple.
Steps start from the project's last commit, so they can't go together while the project has uncommitted changes.
Each step has the fields of a task, and:
- id: a short name of its own ("api", "settings-page")
- writes: every file and folder it may change, from the project's root, no patterns ("src/api", "docs/api.md")
- after: the ids of the steps whose work it needs first, [] for none
- read_only: true for a step that only reads; its writes is []
terminALL checks them: at most ${MAX_WRITERS} steps change files at the same time, each of a sub-agent of its own, in one project, and
never the same files. A step that changes dependencies, lockfiles, migrations, generated code, or types and interfaces
the other steps build on runs first, alone: let the others wait for it. Each step works in a worktree of its own at
the project's last commit, doesn't see the others' work, and doesn't commit: say in each task what the others do that
it must fit. Only the steps that wait for none are sent now. Once they have all ended, terminALL puts their work into
the project's folder together, uncommitted, runs the project's check on it and tells you. Send the rest then, one at a
time, and have the last one commit all of it. A step that changes files it didn't name is left out.`;

/** The most characters a step of this supervisor's may have. */
export const stepLimitOf = (supervisor: Pick<Supervisor, "stepLimit">): number => supervisor.stepLimit || DEFAULT_STEP_LIMIT;

const WORKER_NAMES: Record<ModelProvider, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok" };

/** How the supervisor chooses who does each step of its sub-agents, from the `workers` that can take one now, and hands
 *  work over ("" for an agent without sub-agents: its steps go to the workers you chose). */
export function workersLine(t: AgentType, workers: readonly string[]): string {
  const can = MODEL_PROVIDERS.filter((p) => workers.includes(p));
  if (!t.subAgents.length || !can.length) return "";
  if (can.length === 1) return `Only ${WORKER_NAMES[can[0]]} can take steps on this Mac now: every sub-agent's step goes to it.`;
  return [
    `You decide who does each step. These can take one on this Mac now, and no other: ${can.map((p) => `${WORKER_NAMES[p]} ("${p}")`).join(", ")}.`,
    "Set task.agent to the one that suits the step's work best, whatever the sub-agent is called; \"any\" leaves the step",
    "with the worker its slot names.",
    "A sub-agent's session belongs to its worker. Give its next step to another one and that one starts without it: it",
    "knows nothing of what was said or done. So change a sub-agent's worker only for a reason (the other is better at this",
    "work, or the one that had it failed or can't go on), say it in task.model_reason, and write that task as a complete",
    "handoff: the goal, the agreed steps it needs, what is done and in which files, the branch, what is left, and the",
    "checks that prove it.",
  ].join("\n");
}

/** How the supervisor chooses a model for each step, from the ones each CLI lists now ("" when it may choose none). */
export function modelsLine(models: StepModels): string {
  if (!models) return "";
  const list = (p: ModelProvider, listed: AgentModel[]) => {
    const older = olderModels(listed);
    return listed.length ? listed.map((m) => `${m.id}${m.label !== m.id ? ` (${m.label})` : ""} [${TIER_LABELS[tierOf(p, m.id)].toLowerCase()}`
      + `${older.has(m.id) ? ", older version" : ""}${m.isDefault ? ", its default" : ""}]`).join(", ") : "none listed: only its default";
  };
  const workers = MODEL_PROVIDERS.filter((p) => models[p]);
  return [
    "Models for each step, as each worker's CLI lists them now. Set task.model to one of its worker's models, or \"\" to",
    "run the CLI's own default, and task.model_reason to why, in a few words. The choice is for that step only.",
    ...workers.map((p) => `- ${WORKER_NAMES[p]}: ${list(p, models[p] ?? [])}`),
    "Each model's tier is in brackets; take an older version only when the newest one can't do the step. Planning, reviewing and building steps run only on the strongest models, or \"\"",
    "for the CLI's default; a read-only helper step may use any listed model. Never choose a weaker model to save time",
    "or cost. A model below the step's tier is refused, so is one that isn't listed for the step's worker, and so is a",
    "model with task.agent \"any\".",
    "A step that goes to a session already open keeps that session's model.",
  ].join("\n");
}

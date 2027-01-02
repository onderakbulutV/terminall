// Agent types: what an agent is, defined once and used for any number of agents, the way agent frameworks define an
// agent (a name, a description, instructions, the sub-agents it hands work to, how it knows it is done, and its
// limits). No UI code. Kept in ~/.config/terminall/agent-types.json, next to the library (typesStore.ts).
//
// Two types are built in and can't be changed: Ally's own way of working, which every agent has unless you choose a type of
// yours, and Custom agent, kept for agents made with it before. Duplicate Ally's to make your own. A
// running agent keeps a copy of its type from the moment it started (missions.ts Mission.agentType), so editing or
// deleting a type never changes an agent that is already working.
//
// What a type can't set, because the workers are your own sessions: the model and the tools of each worker. Those
// are the sessions' own settings.
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentGithub } from "@shared/agent";
import { AGENT_IDS, AGENTS, type AgentId } from "@shared/agents";
import { arr, isObject, type Json } from "../json";
import { cpSlice, squeeze } from "./text";
import { rstrip, splitLines, strip } from "./runs/lines";

export const CUSTOM = "custom";
export const PRODUCT_MANAGER = "product-manager";
export const WORKERS = AGENT_IDS;
export type Worker = AgentId;
export const WORKER_NAMES = Object.fromEntries(AGENT_IDS.map((a) => [a, AGENTS[a].name])) as Record<Worker, string>;
export const MAX_TYPES = 50;
export const MAX_SUB_AGENTS = 4;
/** The most sub-agents an agent may have of one that it can have several of. */
export const MAX_COPIES = 4;
export const MAX_NAME = 80, MAX_LABEL = 40, MAX_DESCRIPTION = 300, MAX_SUB_INSTRUCTIONS = 600, MAX_INSTRUCTIONS = 6000;
export const MAX_CHECKS = 12, MAX_CHECK = 600;
export const MAX_STEPS = 30;

export const READ_ONLY_RULE = "Don't change any files, don't commit and don't run commands that change anything: answer in " +
  "words only.";

/** Whether a sub-agent reviews: it changes nothing and is named for reviewing or checking. It starts fresh for
 *  every review, and its findings are filtered before a developer gets them. */
export const reviews = (slot: { id: string; label: string; readOnly: boolean } | null | undefined): boolean =>
  Boolean(slot?.readOnly) && /review|check|verif|test/i.test(`${slot!.id} ${slot!.label}`);

/** Added to a reviewer's step: it judges by the step's and the agent's criteria, not by taste, and once the agent's
 *  workers changed something (`changed`), only what they changed. */
export const reviewRule = (branch: string, criteria: readonly string[], changed: boolean): string =>
  (changed ? `Review only what changed${branch ? ` on the branch ${branch}` : ""} (its diff)` : "Review the code this step names")
  + ", and judge it by this step's goal and acceptance criteria"
  + `${criteria.length ? ` and the agent's success criteria: ${criteria.join("; ")}` : ""}. Report bugs, missing behaviour and `
  + "failing checks; leave out style and naming.";

/** Told to the supervisor with a reviewer's report: its findings are filtered before a developer gets them. */
export const REVIEW_FILTER = "This report is a review. Before you give its findings to a developer, drop those that go "
  + "against the user's instructions, the project's rules or the goal, and those about style only; say in your "
  + "assessment which you dropped and why.";

/** Added to every step that may change files: the project's own rules (and the developer's, at the prompt's end)
 *  decide how it commits, not an example in the step. */
export const PROJECT_RULES_RULE = "Before you commit, read the project's rules file (CLAUDE.md or AGENTS.md at its root, "
  + "if there is one) and follow it and the Rules at the end of this prompt; they decide how a commit message is "
  + "written. Check each commit message against them before you report.";

/** Where an agent writes its pull request's description: a path that is the same inside and outside the fence. */
export const pullText = (id: string): string => join(realpathSync(tmpdir()), `terminall-pull-request-${id.replace(/[^\w-]/g, "")}.md`);

/** What a step that works without you is told about pushing: said so that each command is one auto mode can read. */
export const githubRule = (branch: string, may: AgentGithub, file: string): string => `Only when this task asks for it, push ${branch || "your branch"} to origin, open its pull request${may === "merge" ? " and merge it once its checks pass" : ""}${may === "ask" ? " (the developer is asked about each first)" : ""}. `
  + "Run each of these as a command of its own, never joined with others: git push -u origin <branch>; gh pr create --base <main branch> --title <title> --body-file " + file + " (write the description there first, and give this path as it is)"
  + (may === "merge" ? "; gh pr merge with --rebase, --squash or --merge and no number" : "") + ". Never push with force, to another branch, or past the repository's rules.";

export const isWorker = (value: unknown): value is Worker => (WORKERS as readonly unknown[]).includes(value);

/** A part of an agent that takes steps. The agent chooses the worker for each one (supervisorSystem.workersLine). */
export class SubAgent {
  constructor(
    public id: string,                 // from its label: "planner", "developer-1"
    public label: string,              // "Planner"
    public worker: Worker,             // claude / codex / grok: who takes its first step when the agent doesn't say
    public instructions = "",          // added to every step it gets (one line, shown in the prompt you approve)
    public readOnly = false,           // its steps are told not to change files (an instruction, not a sandbox)
    public keepsPlan = false,          // its latest answer is kept whole as "the plan", which the supervisor reads
    public upTo = 1,                   // above 1: the agent decides how many of it the work needs, at most this many
  ) {}
}

const copies = (s: SubAgent): SubAgent[] => (s.upTo > 1
  ? Array.from({ length: s.upTo }, (_, i) => new SubAgent(`${s.id}-${i + 1}`, `${s.label} ${i + 1}`, s.worker, s.instructions, s.readOnly))
  : [s]);

export interface AgentTypeInit {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
  subAgents?: SubAgent[];
  checks?: string[];
  maxSteps?: number;
  oneProject?: boolean;
  oneBranch?: boolean;
  builtin?: boolean;
}

export class AgentType {
  id: string;
  name: string;
  description: string;
  instructions: string;                // who the agent is: "You are …" (its supervisor's own prompt)
  subAgents: SubAgent[];               // none: any session of the workers you choose
  checks: string[];                    // "Done when", as a new agent starts with them
  maxSteps: number;
  oneProject: boolean;
  oneBranch: boolean;                  // every step of a sub-agent that may change files works on the agent's one branch
  builtin: boolean;

  constructor(init: AgentTypeInit) {
    this.id = init.id;
    this.name = init.name;
    this.description = init.description ?? "";
    this.instructions = init.instructions ?? "";
    this.subAgents = init.subAgents ?? [];
    this.checks = init.checks ?? [];
    this.maxSteps = init.maxSteps ?? 6;
    this.oneProject = init.oneProject ?? false;
    this.oneBranch = init.oneBranch ?? false;
    this.builtin = init.builtin ?? false;
  }

  sub(subId: string): SubAgent | null {
    return this.members().find((s) => s.id === subId) ?? null;
  }

  /** Its sub-agents one by one: of one it can have several of, each with a number ("developer-1", "Developer 1"). */
  members(): SubAgent[] {
    return this.subAgents.flatMap(copies);
  }

  /** Whether a step of this sub-agent may change files (any step may when the type has none). */
  changes(slotId: string): boolean {
    return !this.subAgents.length || this.sub(slotId)?.readOnly === false;
  }

  planKeeper(): SubAgent | null {
    return this.subAgents.find((s) => s.keepsPlan) ?? null;
  }

  workers(): Worker[] {
    return [...new Set(this.subAgents.map((s) => s.worker))].sort();
  }

  /** How many sessions of each kind it may use at most (sub-agents never share one). */
  sessions(): Partial<Record<Worker, number>> {
    const out: Partial<Record<Worker, number>> = {};
    for (const s of this.members()) out[s.worker] = (out[s.worker] ?? 0) + 1;
    return out;
  }

  /** How its sub-agents work, for its supervisor: always added after the instructions, whatever they say. */
  mechanics(): string {
    if (!this.subAgents.length) return "";
    const lines = ["This agent works through these sub-agents, one step at a time; each keeps its own session while the same worker has it:"];
    for (const s of this.subAgents) {
      const extra = (s.readOnly ? " It is told not to change files." : "") +
        (s.keepsPlan ? " Its latest answer is kept in full as the plan." : "") +
        (reviews(s) ? " It starts fresh for every review, without its earlier sessions: give it what to check." : "");
      lines.push(s.upTo > 1
        ? `- ${s.id}-1 to ${s.id}-${s.upTo}: ${s.instructions || s.label}.${extra} You decide how many of these the work needs: `
          + `only ${s.id}-1, unless it has separate parts that change different files; then one for each part.`
        : `- ${s.id}: ${s.instructions || s.label}.${extra}`);
    }
    lines.push("Set task.slot to the sub-agent whose part the step is.");
    const keeper = this.planKeeper();
    if (keeper) {
      lines.push(`The latest plan is given to you in full as "plan". Only you and ${keeper.id} see it: no ` +
        "other sub-agent ever does. When a step builds on the plan, review the plan and write that " +
        "sub-agent's part of it yourself, in your own words: the goal; in changes, the concrete steps " +
        "in order, naming the files they touch; in constraints, what it must keep to or leave alone; " +
        "in acceptance, the tests and checks that prove the step. Leave out what you found wrong in " +
        "the plan and what isn't that sub-agent's part, and don't refer to \"the plan\" as if they " +
        `had it. A step to ${keeper.id} gets its own latest plan attached by terminALL, so a revision ` +
        "only needs to say what to change.");
    }
    lines.push("A sub-agent remembers its own earlier steps in its session, also in the background for a few steps in a " +
      "row, but never what other sub-agents did, and a background step may start fresh: put what a step needs from " +
      "earlier reports into its task.");
    return lines.join("\n");
  }
}

// ---------------------------------------------------------------------------- the built-in types
export const ALLY_INSTRUCTIONS = `You lead a piece of work for a developer, from the request to the finished result, and you are responsible for its
quality. First decide which kind of work it is, and say which and why in your first assessment:
- A question or an investigation, where nothing is to change: ask the researcher, and put the answer in your summary.
- A small fix: a typo, a wording, a value or a version number, or a fault whose cause and place the request already
  names, in one or two files, with nothing to design. Give it straight to a developer.
- Anything else is planned first, also when the request is short or you think you know how to do it. When you aren't
  sure that it is small, it isn't. If a small fix turns out to be more, stop and have it planned.

Planned work:
1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests
   that will prove it works. Give it the request and the constraints in full.
2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the
   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the
   developer if it still isn't.
3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your
   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the
   files they touch, what to keep to, and the tests that prove it. You decide how many developers the
   work needs. Most need one: give it the whole of it. Only when the work has separate parts that
   touch different files, use one developer for each part, each step holding only that developer's part.

All work that changes files, a small fix too:
4. Verify. Have a developer add the tests it calls for (a typo or a wording needs none), run the whole test suite, fix
   what fails, and commit. For a small fix this is part of its one step. You may ask the planner to review the changes
   against the plan.
5. Deliver. Say it is done only when every success criterion is shown met by a report. Your summary says what was
   done, which tests pass, and the branch it is on.

A success criterion that begins with a case this work isn't ("If files changed", "If it was planned") is met: say so in
its evidence.

Your way of working: one small, clear step at a time; never more than the request asks for; ask the
developer instead of guessing when a decision is theirs.`;

export const CUSTOM_INSTRUCTIONS = `You are a careful engineering lead. Your responsibilities are: break the goal into small steps, give
each step to the worker best suited to it, check every report against the success criteria, and ask the
developer instead of guessing when something is unclear.`;

/** A built-in type, frozen: it is shared by everyone who reads it and never changes. */
function frozen(t: AgentType): AgentType {
  t.subAgents.forEach((s) => Object.freeze(s));
  Object.freeze(t.subAgents);
  Object.freeze(t.checks);
  return Object.freeze(t);
}

export const BUILTIN: readonly AgentType[] = Object.freeze([
  frozen(new AgentType({
    id: PRODUCT_MANAGER, name: "Ally",
    description: "Decides how the work is done: a small fix goes straight to a developer, anything larger is planned, built, tested " +
      "and committed on its own branch, and a question is only looked into. It chooses who does each step, and with which model.",
    instructions: ALLY_INSTRUCTIONS,
    subAgents: [
      new SubAgent("planner", "Planner", "codex", "Writes and revises the implementation plan", true, true),
      new SubAgent("researcher", "Researcher", "claude", "Reads the code and answers a question about it", true),
      new SubAgent("developer", "Developer", "claude", "Builds the work, or a separate part of it", false, false, MAX_COPIES),
    ],
    checks: ["Everything the request asks for is done, or its question is answered",
      "If it was planned: the plan was reviewed and covers the whole request",
      "If files changed: the whole test suite passes, with tests for new behaviour",
      "If files changed: the work is committed on the agent's branch"],
    maxSteps: 12, oneProject: true, oneBranch: true, builtin: true,
  })),
  frozen(new AgentType({
    id: CUSTOM, name: "Custom agent",
    description: "Your own goal and workers: each step goes to any session of the workers you " +
      "choose when you start it.",
    instructions: CUSTOM_INSTRUCTIONS, subAgents: [], checks: [], maxSteps: 6, builtin: true,
  })),
]);

// ---------------------------------------------------------------------------- checking one
/** One line of text, its whitespace squeezed, at most `limit` characters ("" for anything but text). */
export const line = (value: unknown, limit: number): string =>
  typeof value === "string" ? cpSlice(squeeze(value), 0, limit) : "";

/** Text kept in lines, each without trailing spaces, at most `limit` characters ("" for anything but text). */
export const text = (value: unknown, limit: number): string =>
  typeof value === "string" ? cpSlice(strip(splitLines(value).map(rstrip).join("\n")), 0, limit) : "";

/** A whole number that isn't a boolean (Python's isinstance(x, int) without bool). */
export const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/** An id from a label: its lowercase letters and digits, joined by "-", at most 40 characters. */
export const slug = (label: string): string => (label.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-").slice(0, 40);

export type Checked = { type: AgentType; problem: "" } | { type: null; problem: string };

const refuse = (problem: string): Checked => ({ type: null, problem });

/** A type from the page or the file, checked: the type, or what to fix. */
export function check(data: unknown): Checked {
  if (!isObject(data)) return refuse("The agent type didn't arrive — try again.");
  const name = line(data.name, MAX_NAME);
  if (!name) return refuse("Give the agent type a name.");
  const instructions = text(data.instructions, MAX_INSTRUCTIONS);
  if (!instructions) return refuse("Write its instructions: who the agent is and what it is responsible for.");
  const raw = arr(data.sub_agents);
  if (raw.length > MAX_SUB_AGENTS) return refuse(`An agent type has at most ${MAX_SUB_AGENTS} sub-agents.`);
  const subs: SubAgent[] = [];
  for (const s of raw) {
    if (!isObject(s)) return refuse("A sub-agent didn't arrive whole — try again.");
    const label = line(s.label, MAX_LABEL);
    if (!label || !slug(label)) return refuse("Give every sub-agent a name (letters or digits).");
    if (!isWorker(s.worker)) return refuse(`Choose Claude Code or Codex for ${label}.`);
    const sub = new SubAgent(slug(label), label, s.worker, line(s.instructions, MAX_SUB_INSTRUCTIONS),
      s.read_only === true, s.keeps_plan === true, s.keeps_plan !== true && isInt(s.up_to) ? Math.max(1, Math.min(MAX_COPIES, s.up_to)) : 1);
    const taken = new Set(subs.flatMap(copies).map((x) => x.id));
    if (copies(sub).some((x) => taken.has(x.id))) return refuse(`Two sub-agents are called “${label}” — give each its own name.`);
    subs.push(sub);
  }
  if (subs.filter((s) => s.keepsPlan).length > 1) return refuse("Only one sub-agent's answer can be the plan.");
  const checks = arr(data.checks).map((x) => line(x, MAX_CHECK)).filter(Boolean).slice(0, MAX_CHECKS);
  const steps = isInt(data.max_steps) ? data.max_steps : 6;
  const type = new AgentType({
    id: typeof data.id === "string" ? line(data.id, 60) : "", name,
    description: line(data.description, MAX_DESCRIPTION), instructions, subAgents: subs, checks,
    maxSteps: Math.max(1, Math.min(MAX_STEPS, steps)),
    oneProject: data.one_project === true,
    oneBranch: data.one_branch === true && subs.some((s) => !s.readOnly),
  });
  return { type, problem: "" };
}

/** A type as it is saved and shown (Python's field names, in Python's order). */
export function toJson(t: AgentType): Json {
  return {
    id: t.id, name: t.name, description: t.description, instructions: t.instructions,
    sub_agents: t.subAgents.map((s) => ({ id: s.id, label: s.label, worker: s.worker, instructions: s.instructions,
      read_only: s.readOnly, keeps_plan: s.keepsPlan, ...(s.upTo > 1 ? { up_to: s.upTo } : {}) })),
    checks: [...t.checks], max_steps: t.maxSteps, one_project: t.oneProject, one_branch: t.oneBranch,
    builtin: t.builtin,
  };
}

/** A type as a running agent keeps it (or as saved): checked like a new one; null when it can't be used. */
export function fromJson(d: unknown): AgentType | null {
  const { type } = check(d);
  if (!type || !isObject(d)) return null;
  if (typeof d.id === "string") type.id = d.id;
  type.builtin = d.builtin === true;
  return type;
}

export function builtin(typeId: string): AgentType | null {
  return BUILTIN.find((t) => t.id === typeId) ?? null;
}

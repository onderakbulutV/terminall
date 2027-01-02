// A supervisor with no AI, for the demo and tests: it gives the goal to the agent's first project and worker,
// follows up on a partial or unreadable report, asks you when a worker is blocked, and is done when a report says
// so. It answers in the protocol, like any supervisor.
import { arr, obj, str, type Json } from "../json";
import { AGENT_DRAFT_SCHEMA, NOTE, REPORT, TERMINALL, YOU } from "./protocol";
import type { Supervisor } from "./supervisorSystem";
import { escapeRegex, GROK_NAME } from "./text";

type Message = { type: string; from: string; round: number; body: Json };

const strings = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === "string");
const strip = (text: string, chars: string): string => {
  let a = 0, b = text.length;
  while (a < b && chars.includes(text[a])) a++;
  while (b > a && chars.includes(text[b - 1])) b--;
  return text.slice(a, b);
};
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

export class ScriptedSupervisor implements Supervisor {
  readonly name = "scripted";
  readonly label = "Built-in demo planner (no AI)";
  readonly language = "English";
  readonly instructions = "";

  async ask(system: string, text: string, schema: Json): Promise<Json> {
    if (schema === AGENT_DRAFT_SCHEMA) return describe(text);
    const payload = obj(JSON.parse(text));
    const agent = obj(payload.agent);
    // what read-only helpers said, and that they ran, isn't a step's answer: it reads past them
    const messages = arr(payload.messages).map((x) => obj(x) as unknown as Message)
      .filter((x) => !(x.type === NOTE && (typeof x.body.helper === "string" || /^Round \d+ also runs/.test(str(x.body.text)))));
    const decision = arr(agent.slots).length ? withSubAgents(agent, messages, str(payload.plan), system.includes(HELPERS_ON))
      : withoutSubAgents(agent, messages);
    // the branch, when the agent's isn't named yet: its goal's English words, as a developer would name it
    return { ...obj(decision), branch: agent.branch === "to name" ? branchFromGoal(str(agent.goal)) : "" };
  }
}

/** A branch for the scripted supervisor (the AI names it from what the work does): "feature/" and the goal's first
 *  words in ASCII letters and digits, else "". */
function branchFromGoal(goal: string): string {
  const words = (goal.toLowerCase().match(/[a-z0-9]+/g) ?? []).slice(0, 6);
  return words.length >= 2 ? `feature/${words.join("-")}` : "";
}

const BLANK = { project: "", agent: "any", slot: "", goal: "", changes: [], constraints: [], acceptance: [] };
/** The line the system prompt has when read-only helpers may run (supervisorSystem.helpersLine). */
const HELPERS_ON = "you may add up to two helpers";

function withoutSubAgents(agent: Json, messages: Message[]): Json {
  const last = messages[messages.length - 1];
  const reports = messages.filter((x) => x.type === REPORT);
  const goals = strings(agent.success_criteria);
  const criteria = (met: boolean, evidence: string) => goals.map((c) => ({ criterion: c, met, evidence }));
  const task = (goal: string, changes: string[]) => ({ ...BLANK, project: strings(agent.projects)[0],
    agent: strings(agent.workers)[0], goal, changes, constraints: strings(agent.constraints), acceptance: [...goals] });
  const decide = (action: string, assessment: string, o: { met?: boolean; evidence?: string; t?: Json; question?: string;
    summary?: string } = {}): Json => ({ action, assessment, criteria: criteria(o.met ?? false, o.evidence ?? ""),
    task: o.t ?? BLANK, question: o.question ?? "", summary: o.summary ?? "" });
  if (last?.type === REPORT) {
    const r = last.body;
    if (r.status === "done") return decide("done", "The worker reports the goal done.", { met: true, evidence: str(r.summary), summary: str(r.summary) });
    if (r.status === "blocked" || r.status === "failed") {
      const question = strings(r.questions)[0] ?? `The worker is ${r.status}: ${str(r.summary)}`;
      return decide("ask", `The worker is ${r.status}.`, { question });
    }
    return decide("send", "The work isn't finished yet.", { t: task("Finish what is left of: " + str(agent.goal),
      ["Continue from where the last step stopped", "End with the report block"]) });
  }
  if (last?.type === NOTE && last.from === YOU && reports.length) {
    return decide("send", "The developer added guidance.", { t: task(str(agent.goal), [str(last.body.text)]) });
  }
  if (last?.type === NOTE && last.from === TERMINALL && last.round > 0) {
    return decide("ask", "The last step didn't give an answer.", { question: "How should I go on?" });
  }
  const guidance = messages.filter((x) => x.type === NOTE && x.from === YOU).map((x) => str(x.body.text));
  return decide("send", "Nothing has been done yet.", { t: task(str(agent.goal), guidance) });
}

/** The demo's agent with sub-agents, whatever they are called: the one whose answer is the plan (if there is one)
 *  writes a plan and revises it once, then the first other sub-agent builds it (from steps written out of the plan)
 *  and tests it, and the goal is delivered. It asks you when a worker is blocked or a step got no answer. */
function withSubAgents(agent: Json, messages: Message[], plan: string, helpersOn = false): Json {
  const subs = arr(agent.slots).map(obj);
  const keeper = subs.find((s) => s.keeps_plan === true) ?? null;
  const others = subs.filter((s) => s !== keeper);
  const writers = others.filter((s) => s.told_not_to_change_files !== true);
  const builders = writers.length ? writers : others.length ? others : subs;
  // a read-only sub-agent reviews beside each building step, when helpers may run
  const reviewer = helpersOn && writers.length ? others.find((s) => s.told_not_to_change_files === true) ?? null : null;
  const reports = messages.filter((x) => x.type === REPORT).map((x) => x.body);
  const last = messages[messages.length - 1];
  const plans = reports.filter((r) => keeper && r.slot === keeper.slot);
  const builderSlots = new Set(builders.map((b) => b.slot));
  const builds = reports.filter((r) => builderSlots.has(r.slot));
  const project = strings(agent.projects)[0];
  const ask = (question: string): Json => ({ action: "ask", assessment: "", criteria: [], task: BLANK, question, summary: "" });
  const step = (sub: Json, goal: string, changes: string[], assessment = ""): Json => ({
    action: "send", assessment, criteria: [], question: "", summary: "",
    task: { ...BLANK, project, agent: sub.worker, slot: sub.slot, goal, changes, constraints: strings(agent.constraints), acceptance: [] },
    helpers: reviewer && sub !== keeper && sub !== reviewer ? [{ ...BLANK, project, agent: reviewer.worker, slot: reviewer.slot,
      goal: "Review the last commit for: " + str(agent.goal), changes: ["Read what the last commit changed", "List what is missing or wrong"],
      constraints: [], acceptance: [] }] : [],
  });
  if (last?.type === NOTE && last.from === TERMINALL && last.round > 0) return ask("A step got no answer. How should I go on?");
  const lastReport = reports[reports.length - 1];
  if (lastReport && (lastReport.status === "blocked" || lastReport.status === "failed")) {
    return ask(strings(lastReport.questions)[0] ?? `A worker is ${lastReport.status}: ${str(lastReport.summary)}`);
  }
  if (keeper && !plans.length) {
    return step(keeper, "Write an implementation plan for: " + str(agent.goal),
      ["List the steps, the files to change, the risks, and the tests that prove it works"], "Nothing is planned yet.");
  }
  if (keeper && plans.length === 1) {
    return step(keeper, "Revise your plan", ["Add a test for each change the plan makes"],
      "The plan doesn't say how each change is tested.");
  }
  if (!builds.length) {
    // the plan's steps in the supervisor's words: the developer never sees the plan itself (no AI here: its
    // sentences, without the report block, become the steps)
    const said = plan.replace(/<terminall-report>[\s\S]*?<\/terminall-report>/g, " ").split(/\s+/).filter(Boolean).join(" ");
    const steps = [...said.matchAll(/(?:^|\s)\d+\.\s+(.*?)(?=\s+\d+\.\s|$)/g)]
      .map((m) => strip(m[1].split(/\.\s/)[0], " .")).slice(0, 8);
    const changes = keeper ? steps.filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)) : [];
    return step(builders[0], str(agent.goal), changes.length ? changes : ["Make the whole change the goal describes"],
      keeper ? "The plan is agreed; its steps are written out for the developer." : "Nothing is done yet.");
  }
  if (builds.length === 1) {
    return step(builders[0], "Run the whole test suite, add the tests the work calls for, fix what fails, and commit", [],
      "It is built; now it is tested.");
  }
  const evidence = str(builds[builds.length - 1].summary);
  const criteria = strings(agent.success_criteria).map((c) => ({ criterion: c, met: true, evidence }));
  const where = agent.branch ? ` on ${str(agent.branch)}` : "";
  return { action: "done", assessment: "Built and tested.", criteria, task: BLANK, question: "",
    summary: `Delivered${where}: ${evidence}`,
    notes: [{ project, section: "commands", note: "Run the whole test suite before a commit: one file's tests miss what the others need." },
      { project, section: "conventions", note: "Every new screen gets a test of its own next to it." }] };
}

const WORD = /[\p{L}\p{N}_-]+/gu;

/** The demo's form from a description: the projects it names, the workers it names (both when it names none),
 *  "done when …" as the success criteria and "don't …" as constraints. No AI: plain text rules. */
function describe(text: string): Json {
  const at = text.indexOf("\n\nDescription:\n");
  const head = at < 0 ? text : text.slice(0, at);
  const description = at < 0 ? "" : text.slice(at + "\n\nDescription:\n".length);
  const parsed: unknown = JSON.parse(head.startsWith("Open projects: ") ? head.slice("Open projects: ".length) : head);
  const names = strings(parsed);
  const low = description.toLowerCase();
  const criteria: string[] = [], constraints: string[] = [], goal: string[] = [];
  for (const sentence of description.split(/(?<=[.!?])\s+|\n+/)) {
    const s = sentence.trim();
    if (!s) continue;
    const m = /^(?:it is )?done when\s+(.*)/i.exec(s);
    if (m) criteria.push(...m[1].split(/,|\band\b/).map((c) => strip(c, " .")).filter(Boolean));
    else if (/^(?:don't|do not|never)\b/i.test(s)) constraints.push(s.replace(/\.+$/, ""));
    else goal.push(s);
  }
  const agents = ["claude", "codex"].filter((a) => low.includes(a));
  if (GROK_NAME.test(description)) agents.push("grok");
  // the name: the goal's first words, without "In <project>," and "have Claude/Codex/Grok"
  const words = goal.join(" ").replace(/^in [\p{L}\p{N}_-]+,?\s*|\b(?:have|use|with) (?:claude|codex)\b\s*/giu, "")
    .replace(/\b(?:[Hh]ave|[Uu]se|[Ww]ith) Grok(?: CLI)?(?![\p{L}\p{N}_])\s*/gu, "");
  return {
    name: capitalize((words.match(WORD) ?? []).slice(0, 3).join(" ")) || "New agent", role: "",
    goal: goal.join(" ") || description.trim(), criteria: criteria.length ? criteria : ["The goal is reached"],
    constraints,
    projects: names.filter((n) => new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegex(n)}(?![\\p{L}\\p{N}_-])`, "iu").test(description)),
    agents, rounds: 6, questions: [],
  };
}

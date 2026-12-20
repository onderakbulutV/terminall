// The built-in splitter: drafts by splitting the request into clauses and giving each to the project it names.
// For tests and the demo, and usable without any account.
import type { Provider, RawPlan } from "./plan";
import { escapeRegex } from "./text";

const WORD = "[\\p{L}\\p{N}_]";        // Python's \w

/** Whether a clause names the project, as a whole word (case ignored). */
const names = (clause: string, project: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegex(project)}(?![\\p{L}\\p{N}_-])`, "iu").test(clause);

const mentions = (clause: string, word: string): boolean => new RegExp(`(?<!${WORD})${word}(?!${WORD})`, "iu").test(clause);

/** Grok by its name: capitalised only, since "grok" is also a word ("help me grok the parser"). */
const GROK = /(?<![\p{L}\p{N}_])Grok(?: CLI)?(?![\p{L}\p{N}_])/u;

/** The agent a clause asks for by name ("" when it names none). */
const agentOf = (clause: string): string =>
  (mentions(clause, "codex") ? "codex" : mentions(clause, "claude") ? "claude" : GROK.test(clause) ? "grok" : "");

/** The clause with its first character upper-cased. */
function sentence(clause: string): string {
  const [first = "", ...rest] = [...clause];
  return first.toUpperCase() + rest.join("");
}

/** The request's clauses: split at full stops, semicolons, new lines and "and", "also", "then". */
function clausesOf(request: string): string[] {
  return request.split(/[.;\n]+|,?\s+(?:and|also|then)\s+/)
    .map((c) => c.replace(/^[ ,]+|[ ,]+$/g, ""))
    .filter(Boolean)
    .map((c) => c.replace(/^(?:and|also|then)\s+/i, ""));
}

interface Task {
  project: string;
  goal: string;
  changes: string[];
  source: string;
  constraints: string[];
  acceptance: string[];
  assumptions: string[];
}

export class FakeProvider implements Provider {
  readonly name = "fake";
  readonly label = "Built-in splitter (no AI)";

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const clauses = clausesOf(request);
    const steps = this.steps(clauses, projectNames);
    if (steps) return steps;
    const tasks = new Map<string, Task>();
    const questions: string[] = [];
    let last: string | null = null;
    for (const clause of clauses) {
      const project: string | null = projectNames.find((n) => names(clause, n)) ?? last;
      if (project === null) {
        questions.push(`Which project is “${clause}” for?`);
        continue;
      }
      last = project;
      if (!tasks.has(project)) {
        tasks.set(project, {
          project, goal: "", changes: [], source: "",
          constraints: ["Keep existing behaviour and tests working", "Change only what this task needs"],
          acceptance: ["The project's tests pass", "The change is described in a short summary"],
          assumptions: [`“${project}” is the open repository with that name`],
        });
      }
      const task = tasks.get(project)!;
      task.changes.push(sentence(clause));
      task.goal = task.goal || sentence(clause);
      task.source = (task.source ? task.source + " · " : "") + clause;
    }
    return { tasks: [...tasks.values()], questions };
  }

  /** A chain when two or more clauses each name an agent ("have Codex review it in acme-api, then have Claude
   *  fix it in mobile-app"): one step per such clause, in order. */
  private steps(clauses: string[], projectNames: string[]): RawPlan | null {
    const named = clauses.map((c) => [c, agentOf(c)] as const).filter(([, who]) => who);
    if (named.length < 2) return null;
    const tasks = [];
    let last: string | null = null;
    for (const [i, [clause, who]] of named.entries()) {
      last = projectNames.find((n) => names(clause, n)) ?? last;
      if (last === null) return { tasks: [], questions: [`Which project is “${clause}” for?`] };
      tasks.push({
        project: last, agent: who, after: i - 1, goal: sentence(clause), changes: [sentence(clause)],
        constraints: i < named.length - 1 ? ["Don't change any files; answer with a report"]
          : ["Use the answer of the earlier step attached below"],
        acceptance: ["The answer says what was done"], assumptions: [], source: clause,
      });
    }
    return { tasks, questions: [] };
  }
}

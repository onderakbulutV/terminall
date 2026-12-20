// The instructions every drafting provider gets, the JSON schema of its answer, and the one message it reads:
// the user's request and the names of the open projects (no paths, transcripts or terminal output).
import { byText, pyDumps } from "./text";

export const SYSTEM = `You turn one developer request into separate coding tasks, one per project.

You get the request and the names of the projects that are open on the developer's machine. Each task
is typed into a Claude Code or Codex session working in that project. For each project the request
mentions, write one task with:
- project: exactly one of the given names, or "" when the request names a project that isn't listed
- agent: "codex", "claude" or "grok" when the request says which one should do the task, otherwise "any"
- after: -1, or the position (from 0) of an earlier task whose result this task needs (see steps below)
- goal: one sentence
- changes: the requested changes, one per item
- constraints: what must not change or break; include requirements the user stated
- acceptance: how to tell the task is done
- assumptions: anything you assumed that the developer should confirm
- source: the words of the request this task comes from
Keep each task to what the request asks for that project. Don't invent work the request doesn't ask
for. If part of the request fits no project, add a question instead of a task.
Steps: when the request asks for work in order, where one session's answer feeds the next (for example
"have Codex write a report, then have Claude implement it", or "use Codex for the plan, then Claude"),
write one task per step, in order, and set the later task's after to the earlier task's position. The
earlier session's final answer will be attached to the later task's prompt, so the later task should
say how to use it (for example: implement the report attached below). A step that only produces a
report or a plan should say, in its constraints, not to change any files.`;

/** The languages tasks can be drafted in; "same": the request's own. */
export const DRAFT_LANGUAGES = ["English", "Turkish", "German", "French", "Spanish", "same"] as const;

export function languageLine(language = "English"): string {
  if (language === "same") return "Write every task in the language the request is written in.";
  const known = (DRAFT_LANGUAGES as readonly string[]).includes(language) ? language : "English";
  return `Write every task in ${known}, whatever language the request is written in.`;
}

/** The built-in instructions with the draft language, then the developer's own standing ones (Settings ›
 *  Agent), if any. */
export function systemPrompt(instructions = "", language = "English"): string {
  const base = `${SYSTEM}\n${languageLine(language)}`;
  const own = (instructions || "").trim();
  if (!own) return base;
  return `${base}\n\nThe developer's standing instructions. Follow them when you write each task, `
    + `unless the request says otherwise:\n${own}`;
}

export const SCHEMA = {
  type: "object",
  properties: {
    tasks: { type: "array", items: {
      type: "object",
      properties: {
        project: { type: "string" }, agent: { type: "string", enum: ["claude", "codex", "grok", "any"] },
        after: { type: "integer" }, goal: { type: "string" },
        changes: { type: "array", items: { type: "string" } },
        constraints: { type: "array", items: { type: "string" } },
        acceptance: { type: "array", items: { type: "string" } },
        assumptions: { type: "array", items: { type: "string" } },
        source: { type: "string" },
      },
      required: ["project", "agent", "after", "goal", "changes", "constraints", "acceptance", "assumptions", "source"],
      additionalProperties: false } },
    questions: { type: "array", items: { type: "string" } },
  },
  required: ["tasks", "questions"],
  additionalProperties: false,
};

/** The open projects' names, sorted, as the JSON list a provider reads. */
export const projectListing = (projectNames: readonly string[]): string => pyDumps([...projectNames].sort(byText));

/** The message a drafting provider reads: the project names, then the request. */
export const draftMessage = (request: string, projectNames: readonly string[]): string =>
  `Open projects: ${projectListing(projectNames)}\n\nRequest:\n${request}`;

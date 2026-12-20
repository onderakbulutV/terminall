// The request composer's rules, without the page: its counter and limit, ⌘Enter, the Project picker's choices, and
// how a request being drafted settles. DOM-free, so it is tested in node (the Python window's composer.js).
import type { AgentDrafted } from "@shared/agent";
import type { AgentModel } from "@shared/agentModels";

const thousands = (n: number) => n.toLocaleString("en-US");

/** The counter under a request: "n / max", and whether it is over. */
export function counter(text: string, max: number): { text: string; over: boolean } {
  const n = text.trim().length;
  return { text: `${thousands(n)} / ${thousands(max)}`, over: n > max };
}

/** Why a request can't be drafted as it is ("" when it can). */
export function requestProblem(text: string, max: number): string {
  const t = text.trim();
  if (!t) return "Write a request first";
  if (t.length > max) {
    return `The request is ${thousands(t.length)} characters; the limit is ${thousands(max)}. Shorten it, or split it into two requests.`;
  }
  return "";
}

export { isSubmitKey } from "../../components/submitKey";

/** Whether a field may be emptied after its text was sent: only if it still holds what was sent. */
export const clearAfter = (sent: string, now: string): boolean => now.trim() === sent.trim();

export const DRAFT_PATIENCE = 30000;  // ms: a request whose drafting stopped without an outcome is let go then

/** A request being drafted: the id the core gave it (null until handed over), what was sent, and when. */
export interface PendingDraft {
  id: string | null;
  text: string;
  since: number;
}

/** What a request being drafted comes to by the chat's latest data: "wait" while its own outcome isn't known, "clear"
 *  when it worked and the field still holds what was sent, "keep" when it failed, the field changed, or drafting
 *  stopped and no outcome came within `patience` (the request then stays to be sent again). */
export function draftSettlement(pending: PendingDraft, data: { drafting?: boolean; drafted?: Record<string, AgentDrafted> } | null,
  current: string, now: number, patience = DRAFT_PATIENCE): "wait" | "clear" | "keep" {
  const outcome = pending.id && data?.drafted ? data.drafted[pending.id] : undefined;
  if (!outcome) {
    if (pending.id === null || data?.drafting || now - pending.since < patience) return "wait";
    return "keep";
  }
  return outcome.ok && clearAfter(pending.text, current) ? "clear" : "keep";
}

export interface ProjectChoice {
  name: string;
  path: string;
  label: string;
  sub: string;
  duplicate: boolean;
  /** The text it puts into the request. */
  reference: string;
}

/** Projects for the Project picker: two with one name are told apart by their folder, in the list and in the text
 *  they put in (routing still asks which one is meant when a request names only the shared name). */
export function projectChoices(projects: { name: string; path: string }[]): ProjectChoice[] {
  const names = new Map<string, number>();
  for (const p of projects) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  return projects.map((p) => {
    const duplicate = (names.get(p.name) ?? 0) > 1;
    return { name: p.name, path: p.path, label: p.name, sub: p.path + (duplicate ? " · same name as another repository" : ""),
      duplicate, reference: duplicate ? `${p.name} (${p.path})` : p.name };
  });
}

const SENDS: Record<string, string> = { "claude-code": "Claude Code, with your plan",
  codex: "Codex, with your plan" };

/** What drafting sends, and to whom (behind the composer's provider button). */
export function privacyText(provider: string): string {
  const sends = SENDS[provider];
  return sends
    ? `Your request, instructions and project names go to ${sends}. No code or transcripts. Nothing is typed until you approve a card.`
    : "Drafted on this Mac by project name; nothing leaves it. Nothing is typed until you approve a card.";
}

const PROVIDER_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", grok: "Grok", fake: "Built-in splitter" };

/** A model's name as its CLI lists it (when `models` has it), else its id. */
export const modelLabel = (model: string, models: readonly AgentModel[] = []): string =>
  models.find((m) => m.id === model)?.label || model;

/** Who drafts, as the request field shows it: the model's name from its CLI's list, else the provider's (its CLI's
 *  default). */
export function draftedByLabel(provider: string, model: string, models: readonly AgentModel[] = []): string {
  if (provider === "fake") return PROVIDER_NAMES.fake;
  return model ? modelLabel(model, models) : PROVIDER_NAMES[provider] || provider;
}

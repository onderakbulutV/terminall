// The request composer's rules, without the page: its counter and limit, ⌘Enter, the Project picker's choices, and
// how a request being drafted settles. DOM-free, so it is tested in node (the Python window's composer.js).
import type { AgentDrafted } from "@shared/agent";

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

/** ⌘Enter, and not while an input method is composing (its Enter picks a candidate). */
export const isSubmitKey = (e: { metaKey: boolean; key: string; isComposing?: boolean; keyCode?: number }): boolean =>
  e.metaKey && e.key === "Enter" && !e.isComposing && e.keyCode !== 229;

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

const SENDS: Record<string, string> = { anthropic: "the Anthropic API with your key", "claude-code": "Claude Code, with your plan",
  codex: "Codex, with your plan" };

/** What drafting sends, and to whom (behind the composer's provider button). */
export function privacyText(provider: string): string {
  const sends = SENDS[provider];
  return sends
    ? `Your request, instructions and project names go to ${sends}. No code or transcripts. Nothing is typed until you approve a card.`
    : "Drafted on this Mac by project name; nothing leaves it. Nothing is typed until you approve a card.";
}

const PROVIDER_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", anthropic: "Claude", fake: "Built-in splitter" };
const MODEL_LABELS: Record<string, string> = { "claude-opus-5-5": "Opus 5.5", "claude-sonnet-5-5": "Sonnet 5.5", "claude-haiku-5-5": "Haiku 5.5" };

/** A model's short name ("Opus 5.5"), else its id. */
export const modelLabel = (model: string): string => MODEL_LABELS[model] ?? model;

/** Who drafts, as the request field shows it: the model's name (else the provider's), with "API" when it goes
 *  through an API key. */
export function draftedByLabel(provider: string, model: string): string {
  if (provider === "fake") return PROVIDER_NAMES.fake;
  const name = model ? modelLabel(model) : PROVIDER_NAMES[provider] || provider;
  return provider === "anthropic" ? `${name} · API` : name;
}

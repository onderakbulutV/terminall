// The cards of a request: built from a provider's checked plan, or from a chain template's steps, and linked into
// chains. Building only: the chat inserts them in front of its cards, records how drafting ended and saves.
import { isObject } from "../json";
import { newCard, type Card, type CardIds, type Project } from "./drafts";
import type { DraftTask } from "./plan";
import { isWorker } from "./types";
import { place, route } from "./routing";

/** What every new card is given: its id (in order), the rules line, and the time it is routed at. */
export interface DraftContext {
  ids: CardIds;
  rules: string;
  now: number;
}

/** One card per task, in order, routed to its project by name among `known`; a task's `after` (a position among
 *  the tasks) makes it the next step of that card's chain. */
export function buildProviderCards(tasks: readonly DraftTask[], known: readonly Project[], context: DraftContext): Card[] {
  const cards: Card[] = [];
  for (const t of tasks) {
    const card = newCard(context.ids.next(), t.project, t.goal, t);
    card.rules = context.rules;
    card.agent = t.agent === "any" ? "" : t.agent;
    link(card, cards, t.after);
    route(card, known, context.now);
    cards.push(card);
  }
  return cards;
}

/** One card per step of a chain template ([{agent, text, after}], filled in) that is an object, in order, placed in
 *  `project`; a step's `after` (a position among those steps) makes it the next step of that card's chain. */
export function buildTemplateCards(steps: unknown, project: Project, source: string, context: DraftContext): Card[] {
  const cards: Card[] = [];
  for (const s of Array.isArray(steps) ? steps.filter(isObject) : []) {
    const card = newCard(context.ids.next(), project.name, typeof s.text === "string" ? s.text : "", { source });
    card.rules = context.rules;
    card.agent = isWorker(s.agent) ? s.agent : "";
    link(card, cards, s.after);
    place(card, project, context.now);
    cards.push(card);
  }
  return cards;
}

/** Makes `card` the step after the earlier card at `after` (a position in `cards`), when it names one. */
function link(card: Card, cards: Card[], after: unknown): void {
  if (!Number.isInteger(after) || (after as number) < 0 || (after as number) >= cards.length) return;
  const prev = cards[after as number];
  prev.chain = prev.chain || "chain-" + prev.id;
  prev.step = prev.step || 1;
  card.chain = prev.chain;
  card.step = prev.step + 1;
  card.after = prev.id;
}

// Where a chain template goes: General Agent Chat makes fresh, unapproved task cards from its steps. That view
// is ported separately; it registers itself here with setChainHandler. Until it does, a chain makes no cards.
import type { ChainStep } from "@shared/library";

/** A chain to make cards from: its filled-in steps, the project they are for and the cards' origin. */
export interface ChainRequest {
  /** "From the library: <entry name>". */
  origin: string;
  steps: ChainStep[];
  /** The project's folder (its repository root). */
  root: string;
}

/** How many cards were made (General Agent Chat then shows them), or why none were. */
export type ChainHandled = { cards: number } | { error: string };

export type ChainHandler = (request: ChainRequest) => Promise<ChainHandled>;

let handler: ChainHandler | null = null;

/** General Agent Chat calls this once it is in the window (null takes it away). */
export function setChainHandler(next: ChainHandler | null): void {
  handler = next;
}

/** Hands a chain to General Agent Chat. */
export function handOffChain(request: ChainRequest): Promise<ChainHandled> {
  if (!handler) return Promise.resolve({ error: "General Agent Chat isn't in this version of terminALL yet, so a chain can't make task cards here." });
  return handler(request);
}

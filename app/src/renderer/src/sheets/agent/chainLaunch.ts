// The Library's "Make the chain's cards": General Agent Chat makes fresh, unapproved task cards from a chain
// template's filled-in steps, then opens on them (once the Library has closed).
import { setChainHandler, type ChainRequest } from "../library/chainHandoff";
import { call, failed } from "./agentApi";
import { openAgent } from "./openAgent";

async function launch(request: ChainRequest): Promise<{ cards: number } | { error: string }> {
  const r = await call("agentLaunchChain", { steps: request.steps, root: request.root, source: request.origin });
  if (failed(r)) return r;
  if (!("cards" in r)) return { error: "The chain's cards couldn't be made — try again." };
  setTimeout(() => openAgent("requests"), 0);          // after the Library closes itself
  return { cards: r.cards };
}

/** Hands chains from the Library to General Agent Chat (called once when the window starts). */
export function registerChainLaunch(): void {
  setChainHandler(launch);
}

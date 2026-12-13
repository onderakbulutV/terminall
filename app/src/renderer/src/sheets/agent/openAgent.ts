// Opening General Agent Chat as a tab (g, the palette, the header's item, after a chain's cards are made).
import { useSheet } from "../../store/sheet";
import { useRequests, type AgentTab } from "./requestsStore";

/** Opens the chat, at `tab` when given (else the tab it showed last). */
export function openAgent(tab?: AgentTab): void {
  if (tab) useRequests.getState().setTab(tab);
  useSheet.getState().open("agent");
}

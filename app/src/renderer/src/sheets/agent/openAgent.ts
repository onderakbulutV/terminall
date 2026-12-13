// Opening General Agent Chat or Agents as a tab (g, the palette, the sidebar, after a chain's cards are made).
import { useSheet } from "../../store/sheet";

export type AgentTab = "requests" | "agents";

/** Opens General Agent Chat (its requests and task cards), or with "agents" the Agents tab. */
export function openAgent(tab: AgentTab = "requests"): void {
  useSheet.getState().open(tab === "agents" ? "agents" : "agent");
}

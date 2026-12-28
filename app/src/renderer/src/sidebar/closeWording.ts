// What closing a session from the window asks first. DOM-free, so it is tested in node.
import { agentName } from "@shared/agents";
import type { SessionRow } from "@shared/dashboard";
import type { ConfirmRequest } from "../dialogs/confirm";

export function closeWording(row: Pick<SessionRow, "name" | "agent" | "status" | "background">): ConfirmRequest {
  const agent = agentName(row.agent);
  const what = row.background ? `${agent} stops this background job.` : `${agent} stops in this session.`;
  const busy = row.status === "working" ? " It is working right now: what it is doing stops halfway." : "";
  return {
    title: `Close ${row.name}?`,
    body: `${what}${busy} Its conversation is kept, so you can continue it later.`,
    confirm: "Close session",
    danger: true,
  };
}

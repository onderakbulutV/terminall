// What an agent's row in Settings › Coding Agents says about its copy. DOM-free.
import type { AgentInstall } from "@shared/agentInstalls";

const megabytes = (bytes: number): string => `${Math.round(bytes / 1e6)} MB`;

/** The row's status while its agent can't run yet, "" once it can. */
export function installText(i: AgentInstall): string {
  switch (i.state) {
    case "ready": return "";
    case "downloading": return `Downloading… ${Math.floor(i.progress * 100)}%`;
    case "unpacking": return "Installing…";
    case "restart": return "Restart terminALL to use it";
    case "missing": return `${i.tooOld ? `Version ${i.tooOld} is too old` : "Not installed"} · ${megabytes(i.size)} download`;
  }
}

/** Which copy runs, for the tip beside the agent's name. */
export function copyText(i: AgentInstall): string {
  if (i.state !== "ready") return "terminALL runs your own copy when it is new enough, and otherwise one it downloads for itself when you click Install.";
  return i.own ? `Version ${i.version}, the copy you installed.` : `Version ${i.version}, terminALL's own copy.`;
}

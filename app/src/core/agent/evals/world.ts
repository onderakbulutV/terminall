// The world an eval's agent sees: one project folder and no sessions, so every step goes to a background run.
import { existsSync } from "node:fs";
import type { ChatWorld } from "../chatWorld";
import type { SessionWriter } from "../dispatch";

export function evalWorld(root: string): ChatWorld {
  return {
    sessions: [],
    folders: [root],
    folderExists: (path) => existsSync(path),
    gitRoot: (path) => (path === root || path.startsWith(root + "/") ? root : null),
    runsHere: () => false,
    find: () => undefined,
    refresh: async () => undefined,
    addFlow: () => undefined,
  };
}

/** No session is ever typed into: an eval's steps run in the background. */
export const noWriter: SessionWriter = {
  problem: async () => "An eval types into no session.",
  type: async () => ({ ok: false, why: "An eval types into no session.", cleared: false, written: false }) as never,
  submit: async () => ({ ok: false, why: "An eval types into no session." }) as never,
};

// The rest of the app takes the agents it offers from shared/agents.ts, so a new entry there shows everywhere.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_IDS } from "@shared/agents";

const SRC = resolve("src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|[tT]esting\.ts$/.test(name) ? [path] : [];
  });
}

/** The files that may name an agent: what only one of them has. Anything offered or worded for every agent comes from
 *  the list, so a new entry shows everywhere. */
const MAY_NAME = new Set([
  "shared/agents.ts",
  "main/chat/chatIpc.ts",                            // each agent's chat driver
  "renderer/src/components/ProviderMark.tsx",        // each agent's mark
  "renderer/src/dashboard/CommitsPanel.tsx",         // commits Claude signs
  "renderer/src/dashboard/DetailsPanel.tsx",         // Claude's 5-hour window
  "renderer/src/settings/modelChoices.ts",           // each agent's own model settings
  "renderer/src/status/usageBars.ts",                // the plans whose usage the status bar shows
  "renderer/src/sheets/agent/agents/TypeEditor.tsx", // a new sub-agent's usual worker
  "renderer/src/sheets/worktree/NewWorktreeSheet.tsx", // what a new worktree starts with
]);

describe("the list of agents", () => {
  it("is the only place that names them in the window, the main process or what they share", () => {
    const named = ["shared", "main", "preload", "renderer/src"].flatMap((d) => files(join(SRC, d)))
      .filter((f) => new RegExp(`["'](?:${AGENT_IDS.join("|")})["']`).test(readFileSync(f, "utf8").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "")))
      .map((f) => relative(SRC, f)).filter((f) => !MAY_NAME.has(f));
    expect(named).toEqual([]);
  });
});

// The Git tools (gitTools.ts) as a tool server inside the app, given to each Claude chat for its folder.
import { z } from "zod";
import { problemText } from "@shared/problems";
import { fullName, GIT_SERVER, gitToolWork, READING_TOOLS, type Ask } from "./gitTools";

type Sdk = typeof import("@anthropic-ai/claude-agent-sdk");

/** What a tool hands back: its text, or the problem in plain words. */
const answer = <A>(work: (args: A) => Promise<string>) => async (args: A) => {
  try {
    return { content: [{ type: "text" as const, text: await work(args) }] };
  } catch (e) {
    return { content: [{ type: "text" as const, text: problemText(e) }], isError: true };
  }
};

const NUMBER = { number: z.number().int().positive().describe("The pull request's number") };

/** The chat's options that add the Git tools: the server, and the reading tools allowed without asking. */
export function gitToolOptions(sdk: Pick<Sdk, "createSdkMcpServer" | "tool">, ask: Ask, cwd: string): Record<string, unknown> {
  const work = gitToolWork(ask, cwd);
  const reading = { annotations: { readOnlyHint: true } };
  const server = sdk.createSdkMcpServer({
    name: GIT_SERVER, version: "1.0.0",
    tools: [
      sdk.tool("git_status", "The Git status of the repository this chat works in: its branch, the branch it tracks, and its uncommitted changes.",
        {}, answer(() => work.git_status()), reading),
      sdk.tool("github_pull_requests", "The open and recently merged pull requests of this repository on GitHub. Works only for a repository the user let terminALL use GitHub for.",
        {}, answer(() => work.github_pull_requests()), reading),
      sdk.tool("github_pull_request", "One pull request of this repository: its state, whether it can be merged, its checks, files and description.",
        NUMBER, answer((a: { number: number }) => work.github_pull_request(a)), reading),
      sdk.tool("github_pull_request_diff", "One pull request's changes as a unified diff.",
        NUMBER, answer((a: { number: number }) => work.github_pull_request_diff(a)), reading),
      sdk.tool("github_merge", "Merge an open pull request of this repository on GitHub. Use it only when the user asks for a merge; they are asked to allow it first.",
        { ...NUMBER, method: z.enum(["merge", "squash", "rebase"]).optional().describe("merge (a merge commit, the default), squash or rebase") },
        answer((a: { number: number; method?: string }) => work.github_merge(a))),
    ],
  });
  return { mcpServers: { [GIT_SERVER]: server }, allowedTools: READING_TOOLS.map(fullName) };
}

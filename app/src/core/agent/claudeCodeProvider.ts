// Drafting (and supervising) with Claude Code on the user's own plan, through its SDK. It runs with no tools, no MCP
// servers, no settings files and no saved session, so it can't read or change anything; terminALL passes in only
// the request, the user's own instructions and the project names.
import { signInMessage } from "@shared/agentAccounts";
import { notInstalled } from "@shared/agentInstalls";
import { isObject, type Json } from "../json";
import { authFailure } from "./accounts";
import { CLI_TIMEOUT, cliError, isExecutable, workDir } from "./cli";
import { ProviderError, type Provider, type RawPlan } from "./plan";
import { draftMessage, SCHEMA, systemPrompt } from "./prompts";

/** The SDK's `query`, as one locked-down answer uses it. */
export type ClaudeQuery = (params: { prompt: string; options: Record<string, unknown> }) => AsyncIterable<unknown>;

/** Claude Code through its SDK: loaded when first asked, its executable ("" the SDK's own) and the environment. */
export interface ClaudeSdk {
  load: () => Promise<ClaudeQuery>;
  executable: string;
  env: Record<string, string>;
  draftsDir: string;
}

export interface ClaudeCodeOptions {
  sdk: ClaudeSdk;
  model?: string;            // "": Claude Code's own choice
  instructions?: string;
  language?: string;
  timeout?: number;          // seconds
}

export class ClaudeCodeProvider implements Provider {
  readonly name = "claude-code";
  readonly label = "Claude Code (your subscription)";
  readonly model: string;

  constructor(private readonly options: ClaudeCodeOptions) {
    this.model = options.model ?? "";
  }

  /** The locked-down session's options: the system prompt and the answer's schema, nothing it could act with. */
  askOptions(system: string, schema: Json): Record<string, unknown> {
    const { sdk } = this.options;
    return {
      cwd: workDir(sdk.draftsDir), env: sdk.env, systemPrompt: system, outputFormat: { type: "json_schema", schema },
      tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false,
      extraArgs: { "disable-slash-commands": null },
      ...(this.model ? { model: this.model } : {}),
      ...(sdk.executable ? { pathToClaudeCodeExecutable: sdk.executable } : {}),
    };
  }

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const { instructions = "", language = "English" } = this.options;
    const result = await this.ask(systemPrompt(instructions, language), draftMessage(request, projectNames), SCHEMA);
    return { tasks: result.tasks || [], questions: result.questions || [] };
  }

  /** One answer in `schema`, for a draft or an agent's supervisor. */
  async ask(system: string, text: string, schema: Json): Promise<Json> {
    const { executable } = this.options.sdk;
    if (executable && !isExecutable(executable)) throw new ProviderError(notInstalled("claude"));
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), (this.options.timeout ?? CLI_TIMEOUT) * 1000);
    let result: Json | null = null;
    let signedOut = false;
    try {
      const query = await this.options.sdk.load();
      for await (const m of query({ prompt: text, options: { ...this.askOptions(system, schema), abortController: stop } })) {
        if (isObject(m) && m.type === "result") result = m;
        if (isObject(m) && m.type === "assistant" && m.error === "authentication_failed") signedOut = true;
      }
    } catch (e) {
      if (!result) {
        if (!stop.signal.aborted && authFailure(e)) throw new ProviderError(signInMessage("claude"), "claude");
        throw cliError("claude", stop.signal.aborted ? 124 : 1, e instanceof Error ? e.message : String(e));
      }
    } finally {
      clearTimeout(timer);
    }
    if (!result && stop.signal.aborted) throw cliError("claude", 124, "");
    if (!result || result.is_error || result.subtype !== "success") {
      if (signedOut) throw new ProviderError(signInMessage("claude"), "claude");
      const detail = result ? String(result.result ?? "") || (Array.isArray(result.errors) ? result.errors.join(" ") : "") : "";
      throw cliError("claude", 1, detail);
    }
    if (!isObject(result.structured_output)) throw new ProviderError("Claude Code didn't answer in the expected shape.");
    return result.structured_output;
  }
}

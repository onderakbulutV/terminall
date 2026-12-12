// Drafting (and supervising) with Claude Code on the user's own plan, through the official `claude` command.
// It runs with no tools, no MCP servers, no settings files and no saved session, so it can't read or change
// anything; terminALL passes in only the request, the user's own instructions and the project names.
import { isObject, parseLine, type Json } from "../json";
import { CLI_TIMEOUT, cliProblem, workDir, type CliTools } from "./cli";
import { ProviderError, type Provider, type RawPlan } from "./plan";
import { draftMessage, SCHEMA, systemPrompt } from "./prompts";
import { pyDumps } from "./text";

export interface ClaudeCodeOptions {
  tools: CliTools;
  model?: string;            // "": Claude Code's own choice
  instructions?: string;
  language?: string;
}

export class ClaudeCodeProvider implements Provider {
  readonly name = "claude-code";
  readonly label = "Claude Code (your subscription)";
  readonly model: string;

  constructor(private readonly options: ClaudeCodeOptions) {
    this.model = options.model ?? "";
  }

  /** The locked-down run: the prompt, the system prompt and the answer's schema. */
  askArgs(binary: string, system: string, text: string, schema: Json): string[] {
    const args = [binary, "-p", text, "--system-prompt", system, "--output-format", "json", "--json-schema", pyDumps(schema),
      "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands"];
    return this.model ? [...args, "--model", this.model] : args;
  }

  /** A draft's run. */
  args(binary: string, request: string, projectNames: string[]): string[] {
    const { instructions = "", language = "English" } = this.options;
    return this.askArgs(binary, systemPrompt(instructions, language), draftMessage(request, projectNames), SCHEMA);
  }

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const result = await this.run((binary) => this.args(binary, request, projectNames));
    return { tasks: result.tasks || [], questions: result.questions || [] };
  }

  /** One answer in `schema`, for an agent's supervisor: the same locked-down run as a draft. */
  ask(system: string, text: string, schema: Json): Promise<Json> {
    return this.run((binary) => this.askArgs(binary, system, text, schema));
  }

  private async run(argsFor: (binary: string) => string[]): Promise<Json> {
    const { tools } = this.options;
    const binary = tools.find("claude");
    if (!binary) throw new ProviderError("Claude Code isn't installed (no `claude` command found).");
    const { code, stdout, stderr } = await tools.run(argsFor(binary), workDir(tools.draftsDir), CLI_TIMEOUT);
    const data = parseLine(stdout);
    if (code !== 0 || !isObject(data) || data.is_error || data.subtype !== "success") {
      const detail = (isObject(data) ? data.result : "") || stderr;
      throw new ProviderError(cliProblem("Claude Code", code, String(detail)));
    }
    if (!isObject(data.structured_output)) throw new ProviderError("Claude Code didn't answer in the expected shape.");
    return data.structured_output;
  }
}

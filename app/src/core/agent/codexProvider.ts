// Drafting (and supervising) with Codex on the user's own plan, through the official `codex` command. It runs
// in its read-only sandbox, keeps no session, and is told to answer without running commands. Codex reads the
// answer's schema from a file and writes its answer to another, so every call gets a folder of its own (a draft
// and an agent's supervisor never touch each other's files).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { notInstalled } from "@shared/agentInstalls";
import { isObject, parseLine, type Json } from "../json";
import { CLI_TIMEOUT, cliError, workDir, type CliTools } from "./cli";
import { ProviderError, type Provider, type RawPlan } from "./plan";
import { draftMessage, SCHEMA, systemPrompt } from "./prompts";

const NO_COMMANDS = "Answer only with the JSON. Don't run commands or read files.";

export interface CodexOptions {
  tools: CliTools;
  model?: string;            // "": Codex's own default
  instructions?: string;
  language?: string;
}

export class CodexProvider implements Provider {
  readonly name = "codex";
  readonly label = "Codex (your subscription)";

  readonly model: string;

  constructor(private readonly options: CodexOptions) {
    this.model = options.model ?? "";
  }

  /** The read-only, ephemeral run: the schema and answer files are in `folder`. */
  askArgs(binary: string, folder: string, prompt: string): string[] {
    return [binary, "exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-C", folder,
      ...(this.model ? ["--model", this.model] : []),
      "--output-schema", join(folder, "schema.json"), "-o", join(folder, "answer.json"), prompt];
  }

  /** A draft's run. */
  args(binary: string, folder: string, request: string, projectNames: string[]): string[] {
    const { instructions = "", language = "English" } = this.options;
    const prompt = `${systemPrompt(instructions, language)}\n\n${NO_COMMANDS}\n\n${draftMessage(request, projectNames)}`;
    return this.askArgs(binary, folder, prompt);
  }

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const data = await this.run(SCHEMA, (binary, folder) => this.args(binary, folder, request, projectNames));
    return { tasks: data.tasks || [], questions: data.questions || [] };
  }

  /** One answer in `schema`, for an agent's supervisor: the same read-only, ephemeral run as a draft. */
  ask(system: string, text: string, schema: Json): Promise<Json> {
    return this.run(schema, (binary, folder) => this.askArgs(binary, folder, `${system}\n\n${NO_COMMANDS}\n\n${text}`));
  }

  private async run(schema: Json, argsFor: (binary: string, folder: string) => string[]): Promise<Json> {
    const { tools } = this.options;
    const binary = tools.find("codex");
    if (!binary) throw new ProviderError(notInstalled("codex"));
    const folder = mkdtempSync(join(workDir(tools.draftsDir), "codex-"));
    try {
      writeFileSync(join(folder, "schema.json"), JSON.stringify(schema));
      const { code, stderr } = await tools.run(argsFor(binary, folder), folder, CLI_TIMEOUT);
      if (code !== 0) throw cliError("codex", code, stderr);
      return readAnswer(join(folder, "answer.json"));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}

function readAnswer(path: string): Json {
  let data: unknown;
  try {
    data = parseLine(readFileSync(path, "utf8"));
  } catch {
    data = undefined;
  }
  if (!isObject(data)) throw new ProviderError("Codex didn't answer in the expected shape.");
  return data;
}

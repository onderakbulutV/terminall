// Drafting (and supervising) with Grok on the user's own plan, through the official `grok` command run headless
// (`grok -p`). Grok may use only its own task list, starts no sub-agents and runs in its read-only sandbox, in an
// empty folder of its own that is removed afterwards. Grok takes no answer schema, so the schema goes in the
// prompt and the answer is checked against it here.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isObject, parseLine, type Json } from "../json";
import { CLI_TIMEOUT, cliError, workDir, type CliTools } from "./cli";
import { ProviderError, type Provider, type RawPlan } from "./plan";
import { draftMessage, SCHEMA, systemPrompt } from "./prompts";
import { fitsSchema } from "./schemaCheck";
import { askUsage } from "./grokUsage";
import type { UsageReport } from "./planUsage";

/** What keeps a headless run from acting: one harmless tool allowed, no sub-agents, the read-only sandbox. */
export const GROK_LOCKDOWN = ["--tools", "todo_write", "--disallowed-tools", "Agent", "--sandbox", "read-only"];
/** The flags `grok --help` must list: a Grok without them would run with all its tools. */
export const GROK_NEEDED_FLAGS = ["--output-format", "--tools", "--disallowed-tools", "--sandbox"];
export const GROK_TOO_OLD = "This Grok can't turn its tools off for drafting. Update it with `grok update`, then try again.";
const SHAPE = "Grok didn't answer in the expected shape.";

const answerRules = (schema: Json): string =>
  "Answer only with one JSON object, without code fences or any other text. Don't run commands, use tools or read files. "
  + `Give every field this JSON schema lists:\n${JSON.stringify(schema)}`;

export interface GrokOptions {
  tools: CliTools;
  model?: string;            // "": Grok's own default
  instructions?: string;
  language?: string;
  /** What Grok says about the plan's usage before it answers. */
  usage?: (report: UsageReport) => void;
}

export class GrokProvider implements Provider {
  readonly name = "grok";
  readonly label = "Grok (your subscription)";
  readonly model: string;

  constructor(private readonly options: GrokOptions) {
    this.model = options.model ?? "";
  }

  /** The headless, locked-down run of one prompt. */
  askArgs(binary: string, prompt: string): string[] {
    return [binary, "-p", prompt, "--output-format", "json", ...(this.model ? ["--model", this.model] : []), ...GROK_LOCKDOWN];
  }

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const { instructions = "", language = "English" } = this.options;
    const data = await this.ask(systemPrompt(instructions, language), draftMessage(request, projectNames), SCHEMA);
    return { tasks: data.tasks || [], questions: data.questions || [] };
  }

  /** One answer in `schema`, for a draft or an agent's supervisor. */
  async ask(system: string, text: string, schema: Json): Promise<Json> {
    const { tools } = this.options;
    const binary = tools.find("grok");
    if (!binary) throw new ProviderError("Grok isn't installed (no `grok` command found).");
    const folder = mkdtempSync(join(workDir(tools.draftsDir), "grok-"));
    try {
      const help = await tools.run([binary, "--help"], folder, 10);
      if (help.code !== 0) throw cliError("grok", help.code, help.stderr);
      if (!GROK_NEEDED_FLAGS.every((flag) => listsFlag(help.stdout + help.stderr, flag))) throw new ProviderError(GROK_TOO_OLD);
      // Grok's background service has to run already: a run in the sandbox can't start it
      if (/^\s+usage\s/m.test(help.stdout)) await askUsage(tools, binary, folder, this.options.usage);
      const prompt = `${system}\n\n${answerRules(schema)}\n\n${text}`;
      const { code, stdout, stderr } = await tools.run(this.askArgs(binary, prompt), folder, CLI_TIMEOUT);
      if (code !== 0) throw cliError("grok", code, stderr);
      const answer = readAnswer(stdout);
      if (!fitsSchema(answer, schema)) throw new ProviderError(SHAPE);
      return answer;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}

const listsFlag = (help: string, flag: string): boolean => new RegExp(`(?:^|[\\s,\\[])${flag}(?![\\w-])`, "m").test(help);

/** The answer inside Grok's JSON result (`{"text": …, "stopReason": …, "sessionId": …}`). */
export function readAnswer(stdout: string): Json {
  const lines = stdout.trim().split("\n").reverse();
  const result = [stdout.trim(), ...lines].map((l) => parseLine(l.trim())).find(isObject);
  if (!result || typeof result.text !== "string") throw new ProviderError(SHAPE);
  const answer = jsonIn(result.text);
  if (!isObject(answer)) throw new ProviderError(SHAPE);
  return answer;
}

/** The JSON object a reply holds, also when the model wrapped it in a code fence or a sentence. */
function jsonIn(text: string): unknown {
  const whole = parseLine(text.trim());
  if (whole !== undefined) return whole;
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  return start >= 0 && end > start ? parseLine(text.slice(start, end + 1)) : undefined;
}

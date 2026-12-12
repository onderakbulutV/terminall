// Drafting (and supervising) with Claude through the Anthropic API, with the key the user saved in Settings ›
// Agent (kept in the macOS Keychain). It never falls back to other credentials on the machine: without a saved
// key it refuses. The HTTP call is injected; the key goes only into its header, never into a message.
import { arr, isObject, obj, parseLine, str, type Json } from "../json";
import { ProviderError, type Provider, type RawPlan } from "./plan";
import { draftMessage, SCHEMA, systemPrompt } from "./prompts";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const API_URL = "https://api.anthropic.com";
export const API_VERSION = "2026-10-21";
const TIMEOUT = 120;               // seconds

export interface HttpResponse {
  status: number;
  body: string;
}

/** POSTs a request; throws when the host can't be reached (or the call times out, `timeout` in seconds). */
export type HttpPost = (url: string, init: { headers: Record<string, string>; body: string; timeout: number }) => Promise<HttpResponse>;

/** The real HttpPost, through fetch. No retries: a failed draft says why, and the user tries again. */
export const fetchPost: HttpPost = async (url, { headers, body, timeout }) => {
  const response = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(timeout * 1000) });
  return { status: response.status, body: await response.text() };
};

export interface AnthropicOptions {
  apiKey: string | null;
  post: HttpPost;
  model?: string;
  instructions?: string;
  language?: string;
}

/** A safe message for a failed call, from its HTTP status (0: the API couldn't be reached). */
export function apiError(status: number): string {
  if (status === 401) return "The API key was refused — check it in Settings › Agent.";
  if (status === 429) return "Rate limited by the API — try again in a minute.";
  if (status === 0) return "Couldn't reach the Anthropic API.";
  return `The API returned an error (${status}).`;
}

/** What the request's stop reason and a refused or cut-off answer say. */
interface Wording {
  refused: string;
  cut: string;
  shape: string;
}

const DRAFT: Wording = {
  refused: "Claude declined to draft this request.",
  cut: "The drafts were too long and got cut off — split the request.",
  shape: "The reply wasn't the expected JSON.",
};
const SUPERVISE: Wording = {
  refused: "Claude declined to answer.",
  cut: "The supervisor's answer was too long and got cut off.",
  shape: "The supervisor's answer wasn't the expected JSON.",
};

export class AnthropicProvider implements Provider {
  readonly name = "anthropic";
  readonly label = "Claude (your Anthropic API key)";
  readonly model: string;

  constructor(private readonly options: AnthropicOptions) {
    this.model = options.model || DEFAULT_MODEL;
  }

  /** A request body: the system prompt, one user message, and the answer's schema. */
  body(system: string, text: string, schema: Json): Json {
    return {
      model: this.model,
      max_tokens: 16000,
      system,
      output_config: { effort: "medium", format: { type: "json_schema", schema } },
      messages: [{ role: "user", content: text }],
    };
  }

  /** A draft's whole request body: the system prompt, the user's request and the project names. */
  payload(request: string, projectNames: string[]): Json {
    const { instructions = "", language = "English" } = this.options;
    return this.body(systemPrompt(instructions, language), draftMessage(request, projectNames), SCHEMA);
  }

  async plan(request: string, projectNames: string[]): Promise<RawPlan> {
    const data = await this.send(this.payload(request, projectNames), DRAFT);
    return { tasks: data.tasks || [], questions: data.questions || [] };
  }

  /** One answer in `schema`, for an agent's supervisor (the request body has the same shape as a draft's). */
  ask(system: string, text: string, schema: Json): Promise<Json> {
    return this.send(this.body(system, text, schema), SUPERVISE);
  }

  private async send(body: Json, wording: Wording): Promise<Json> {
    const { apiKey, post } = this.options;
    if (!apiKey) throw new ProviderError("No API key is saved: add yours in Settings › Agent.");
    let response: HttpResponse;
    try {
      response = await post(`${API_URL}/v1/messages`, {
        headers: { "x-api-key": apiKey, "anthropic-version": API_VERSION, "content-type": "application/json" },
        body: JSON.stringify(body), timeout: TIMEOUT,
      });
    } catch {
      throw new ProviderError(apiError(0));
    }
    if (response.status !== 200) throw new ProviderError(apiError(response.status));
    const message = obj(parseLine(response.body));
    if (message.stop_reason === "refusal") throw new ProviderError(wording.refused);
    if (message.stop_reason === "max_tokens") throw new ProviderError(wording.cut);
    const text = str(arr(message.content).map(obj).find((b) => b.type === "text")?.text);
    const data = parseLine(text);
    if (!isObject(data)) throw new ProviderError(wording.shape);
    return data;
  }
}

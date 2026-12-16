// The models an agent's steps may run with: strong ones only. Claude Opus is the one for every step, Fable for the
// hardest problems; Codex's newest astra model is the one for Codex's steps. A smaller model is never offered, and a
// step with no model chosen runs with the first one, never with the CLI's own default.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export { STEP_CLAUDE_MODELS } from "../config/agentSettings";
import { STEP_CLAUDE_MODELS } from "../config/agentSettings";
import type { StepModels } from "./protocol";

/** The models an agent with these settings may choose, each kind of worker's first being the one a step runs with
 *  when it chose none: Opus (then Fable) for Claude Code; for Codex, its newest astra, always, then the other Codex
 *  models switched on in Settings (those Codex still lists). */
export function stepModels(on: boolean, claude: string[], codex: string[], codexNames: () => string[], codexDefault = ""): StepModels {
  if (!on) return null;
  const names = codexNames();
  const astra = newestAstra(names);
  const others = codex.filter((n) => n !== astra && (!names.length || names.includes(n)));
  return {
    claude: STEP_CLAUDE_MODELS.filter((m) => claude.includes(m)), codex: astra ? [astra, ...others] : others,
    // a plan may also be written by Sonnet, or by Codex's own default model, which plans first as it always did
    plan: { claude: [...PLAN_CLAUDE_MODELS], codex: [...new Set([codexDefault, astra].filter(Boolean))] },
  };
}

/** The Claude models a planning step may run with, the one it runs with when none is chosen first. */
export const PLAN_CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;

/** Codex's own default model, from its config.toml (CODEX_HOME, else ~/.codex); "" when it names none. Only that line
 *  is read. */
export function codexDefaultModel(home: string, env: Record<string, string | undefined> = process.env, read = (p: string) => readFileSync(p, "utf8")): string {
  try {
    const text = read(join(env.CODEX_HOME || join(home, ".codex"), "config.toml"));
    const top = text.split(/^\s*\[/m)[0];                  // the top-level model, before any [table]
    return /^\s*model\s*=\s*"([^"\n]{1,64})"/m.exec(top)?.[1] ?? "";
  } catch {
    return "";
  }
}

/** Codex's models for Settings: its newest astra first (the one its steps run with), then the others as Codex lists
 *  them; its own internal entries left out. */
export function codexChoices(names: string[]): string[] {
  const astra = newestAstra(names);
  return [...(astra ? [astra] : []), ...names.filter((n) => n !== astra && n.startsWith("gpt-") && n !== "gpt-reserve")];
}

/** The newest astra model among Codex's own list of models (its models_cache.json), "" when there is none.
 *  "gpt-6.3-astra" is newer than "gpt-6.2-astra" and "gpt-6-astra". */
export function newestAstra(names: string[]): string {
  const version = (name: string) => (/^gpt-(\d+(?:\.\d+)*)-astra$/.exec(name)?.[1] ?? "").split(".").map(Number);
  const astra = names.filter((n) => /^gpt-\d+(?:\.\d+)*-astra$/.test(n));
  const newer = (a: number[], b: number[]) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
    return false;
  };
  return astra.reduce((best, n) => (!best || newer(version(n), version(best)) ? n : best), "");
}

/** The model names Codex lists on this Mac (CODEX_HOME, else ~/.codex); [] when it lists none. Only the names are read. */
export function codexModelNames(home: string, env: Record<string, string | undefined> = process.env,
  read = (p: string) => readFileSync(p, "utf8")): string[] {
  try {
    const data = JSON.parse(read(join(env.CODEX_HOME || join(home, ".codex"), "models_cache.json"))) as { models?: unknown };
    return (Array.isArray(data.models) ? data.models : [])
      .map((m) => (typeof m === "object" && m !== null ? (m as Record<string, unknown>).slug : undefined))
      .filter((s): s is string => typeof s === "string");
  } catch {
    return [];
  }
}

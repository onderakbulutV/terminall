// The model choices Settings › Agents shows until it reads the model catalog: Codex's models from its own cache and
// config, and the planning step's Claude models. Agents' steps no longer use these.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The Claude models Settings offers a planning step. */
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

/** Codex's models for Settings: its newest astra first, then the others as Codex lists them; its own internal entries
 *  left out. */
export function codexChoices(names: string[]): string[] {
  const astra = newestAstra(names);
  return [...(astra ? [astra] : []), ...names.filter((n) => n !== astra && n.startsWith("gpt-") && n !== "gpt-reserve")];
}

/** The newest astra model among Codex's own list of models, "" when there is none. */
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

// Synthetic transcripts for tests: no real transcripts, paths or names.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const HOME = "/Users/test";

export const iso = (ts: number) => new Date(ts * 1000).toISOString();

/** One transcript line in Claude Code's compact JSON format (the parser's quick filter relies on it). */
export const line = (record: object) => JSON.stringify(record);

export function assistant(ts: number, id: string, content: object[], stop = "tool_use", model = "claude-opus-5-5", usage?: object) {
  return line({
    type: "assistant", timestamp: iso(ts), cwd: "/tmp/proj",
    message: { id, model, stop_reason: stop, content,
      usage: usage ?? { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
  });
}

export function user(ts: number, content: string | object[]) {
  return line({ type: "user", timestamp: iso(ts), message: { role: "user", content } });
}

/** A new empty folder for one test. */
export const tempDir = () => mkdtempSync(join(tmpdir(), "terminall-test-"));

/** Writes `lines` as a JSONL file in `dir` and returns its path. */
export function writeLines(dir: string, name: string, lines: string[]): string {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
}

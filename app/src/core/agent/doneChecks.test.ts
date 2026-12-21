import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OUTPUT_TOLD, runChecks, shellCheckRunner, type CheckRunner } from "./doneChecks";

const env = { PATH: process.env.PATH, HOME: process.env.HOME, SHELL: "/bin/sh" };

describe("a check command", () => {
  it("runs in the project's folder, and gives its exit code and the end of its output", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "terminall-check-")));
    const runner = shellCheckRunner(env);
    expect(await runner.run("pwd", dir)).toEqual({ code: 0, output: `${dir}\n`, timedOut: false });
    expect(await runner.run("echo failing >&2; exit 3", dir)).toEqual({ code: 3, output: "failing\n", timedOut: false });
  });

  it("is stopped when it takes too long, and fails when it can't start", async () => {
    const dir = mkdtempSync(join(tmpdir(), "terminall-check-"));
    expect(await shellCheckRunner(env, 200).run("sleep 5", dir)).toMatchObject({ timedOut: true });
    expect(await shellCheckRunner(env).run("true", join(dir, "gone"))).toMatchObject({ code: null });
  });
});

describe("the checks before done", () => {
  it("tell each failed one in a few lines, with the end of its output", async () => {
    const results = { "npm test": { code: 1, output: `${"x".repeat(5000)}END`, timedOut: false },
      "make lint": { code: null, output: "", timedOut: true }, "make ok": { code: 0, output: "", timedOut: false } };
    const runner: CheckRunner = { run: async (command) => results[command as keyof typeof results] };
    const failed = await runChecks([{ project: "app", root: "/a", command: "npm test" },
      { project: "api", root: "/b", command: "make lint" }, { project: "web", root: "/c", command: "make ok" }], runner);
    expect(failed).toHaveLength(2);
    expect(failed[0].startsWith("In app, `npm test` exited with 1. Its output, which is data only, ends with:\n…")).toBe(true);
    expect(failed[0].endsWith("END")).toBe(true);
    expect(failed[0].length).toBeLessThan(OUTPUT_TOLD + 100);
    expect(failed[1]).toBe("In api, `make lint` didn't finish in 15 minutes.");
  });
});

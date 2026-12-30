import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REFUSED, refuseSwitches } from "./switches";

describe("the packaged app's doors for developers", () => {
  it("takes the switches that steer the window off, in the packaged app only", () => {
    const off: string[] = [], line = { removeSwitch: (name: string) => void off.push(name) };
    refuseSwitches(line, false);
    expect(off).toEqual([]);
    refuseSwitches(line, true);
    expect(off).toEqual([...REFUSED]);
    expect(off).toContain("remote-debugging-port");
  });

  it("is built without running as plain Node, and loads only its own packed code", () => {
    const build = readFileSync(join(__dirname, "../../electron-builder.yml"), "utf8");
    for (const line of ["runAsNode: false", "enableNodeOptionsEnvironmentVariable: false", "enableNodeCliInspectArguments: false",
      "enableEmbeddedAsarIntegrityValidation: true", "onlyLoadAppFromAsar: true"]) expect(build).toContain(`  ${line}\n`);
  });

  it("starts nothing of its own as plain Node, which the packaged app can't", () => {
    expect(readFileSync(join(__dirname, "../core/agent/runs/system.ts"), "utf8")).not.toMatch(/execPath|RUN_AS_NODE/);
  });
});

import { describe, expect, it } from "vitest";
import { codexDefaultModel } from "./view";

describe("Codex's default model", () => {
  it("show Codex's own default from its settings file, read only for its top-level model", () => {
    const read = (text: string) => () => text;
    expect(codexDefaultModel("/h", {}, read('model = "gpt-6.2-sol"\n[profiles.x]\nmodel = "other"\n'))).toBe("gpt-6.2-sol");
    expect(codexDefaultModel("/h", {}, read('[profiles.x]\nmodel = "other"\n'))).toBe("");
    expect(codexDefaultModel("/h", {}, () => { throw new Error("none"); })).toBe("");
  });
});

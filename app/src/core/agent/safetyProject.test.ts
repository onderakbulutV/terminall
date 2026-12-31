import { expect, it } from "vitest";
import { check } from "./safety";
import { realPaths } from "./safetyPaths";

it("never answers for you what a project would run by itself", () => {
  expect(check("ProjectCommands", "run this project's own commands", "SessionStart: npm test", "/tmp", realPaths())).toBe("the project would run commands of its own without asking");
});

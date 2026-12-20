import { describe, expect, it } from "vitest";
import { FakeProvider } from "./fakeProvider";
import { REQUEST } from "./fixtures";
import { validate } from "./plan";

describe("a provider's answer is untrusted", () => {
  it("keeps strings only, a known project name, and capped sizes", async () => {
    const plan = validate({ tasks: [{ project: "TERMINALL", goal: "ok", changes: ["a", 3], constraints: "no" }, { project: "x", goal: "" }, "junk"],
      questions: ["q", 5] }, ["terminall"]);
    expect(plan.tasks).toEqual([{ agent: "any", after: -1, project: "terminall", goal: "ok", changes: ["a"], constraints: [],
      acceptance: [], assumptions: [], source: "" }]);
    expect(plan.questions).toEqual(["q"]);
    expect(validate({ tasks: "x", questions: null }, [])).toEqual({ tasks: [], questions: [] });
  });

  it("lets a step point back only to a kept earlier task", () => {
    const tasks = [{ goal: "a", after: 1 }, { goal: "" }, { goal: "c", after: 0 }, { goal: "d", after: 1 }, { goal: "e", after: true }];
    expect(validate({ tasks, questions: [] }, []).tasks.map((t) => t.after)).toEqual([-1, 0, -1, -1]);
  });
});

describe("the built-in splitter", () => {
  it("splits a request by the projects it names", async () => {
    const plan = await new FakeProvider().plan(REQUEST + " Also add tests to Terminall; and fix typos.", ["terminall", "mobile-app"]);
    const by = Object.fromEntries((plan.tasks as { project: string; changes: string[] }[]).map((t) => [t.project, t]));
    expect(by.terminall.changes).toEqual(["Add a command palette to Terminall", "Add tests to Terminall", "Fix typos"]);
    expect(by["mobile-app"].changes).toEqual(["Improve draft search in Mobile-app"]);
  });

  it("asks which project a clause is for when it names none", async () => {
    expect((await new FakeProvider().plan("Fix the login bug in Nowhere", ["terminall"])).questions)
      .toEqual(["Which project is “Fix the login bug in Nowhere” for?"]);
  });

  it("makes a chain when clauses name agents", async () => {
    const plan = await new FakeProvider().plan("Have Codex review it in mobile-app, then have Claude fix it in terminall", ["terminall", "mobile-app"]);
    const tasks = plan.tasks as { project: string; agent: string; after: number; constraints: string[] }[];
    expect(tasks.map((t) => [t.project, t.agent, t.after])).toEqual([["mobile-app", "codex", -1], ["terminall", "claude", 0]]);
    expect(tasks[0].constraints).toEqual(["Don't change any files; answer with a report"]);
  });

  it("asks for Grok only by its capitalised name, not for the word grok", async () => {
    const plan = await new FakeProvider().plan("Have Grok review it in mobile-app, then have Codex fix it in terminall", ["terminall", "mobile-app"]);
    expect((plan.tasks as { agent: string }[]).map((t) => t.agent)).toEqual(["grok", "codex"]);
    const cli = await new FakeProvider().plan("Have the Grok CLI review it in mobile-app, then have Claude fix it in terminall", ["terminall", "mobile-app"]);
    expect((cli.tasks as { agent: string }[]).map((t) => t.agent)).toEqual(["grok", "claude"]);
    // one agent named, so no chain: a single task, the word grok left in it
    for (const request of ["Help me grok the parser in terminall, then have Codex fix it", "GROK the parser in terminall, then have Codex fix it"]) {
      const word = await new FakeProvider().plan(request, ["terminall"]);
      expect((word.tasks as { agent?: string; changes: string[] }[]).map((t) => [t.agent, t.changes.length])).toEqual([[undefined, 2]]);
    }
  });

  it("matches project names as whole words only", async () => {
    const plan = await new FakeProvider().plan("Fix the api-gateway and fix the api", ["api"]);
    expect((plan.tasks as { source: string }[]).map((t) => t.source)).toEqual(["fix the api"]);
    expect(plan.questions).toEqual(["Which project is “Fix the api-gateway” for?"]);
  });
});

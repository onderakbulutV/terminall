import { describe, expect, it } from "vitest";
import { AnthropicProvider, apiError, type HttpPost } from "./anthropicProvider";
import { FakeProvider } from "./fakeProvider";
import { REQUEST } from "./fixtures";
import { Keychain, MemoryKeychain, type SecurityRunner } from "./keychain";
import { ProviderError, validate } from "./plan";
import { draftMessage } from "./prompts";

const TASKS = { tasks: [{ project: "terminall", goal: "Add a palette", changes: ["Palette"], constraints: [], acceptance: [],
  assumptions: [], source: "palette" }], questions: [] };

/** An API that answers with this message (as JSON text) and keeps what it was sent. */
function api(message: object, status = 200) {
  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
  const post: HttpPost = async (url, init) => {
    sent.push({ url, headers: init.headers, body: init.body });
    return { status, body: JSON.stringify(message) };
  };
  return { sent, post };
}

const reply = (data: object, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(data) }] });

describe("the Anthropic API provider", () => {
  it("sends only the request and the project names, with the key in its header", async () => {
    const { sent, post } = api(reply(TASKS));
    const plan = await new AnthropicProvider({ apiKey: "sk-ant-test", post }).plan(REQUEST, ["terminall", "mobile-app"]);
    expect(validate(plan, ["terminall", "mobile-app"]).tasks.map((t) => t.goal)).toEqual(["Add a palette"]);
    const [{ url, headers, body }] = sent;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(headers["x-api-key"]).toBe("sk-ant-test");
    expect(body).not.toContain("sk-ant-test");
    const data = JSON.parse(body);
    expect(data.model).toBe("claude-opus-5-5");
    expect(data.messages).toEqual([{ role: "user", content: draftMessage(REQUEST, ["terminall", "mobile-app"]) }]);
    expect(data.messages[0].content.startsWith('Open projects: ["mobile-app", "terminall"]')).toBe(true);
    expect(data.output_config.format.type).toBe("json_schema");
  });

  it("needs a saved key", async () => {
    await expect(new AnthropicProvider({ apiKey: null, post: api({}).post }).plan("x", [])).rejects.toThrow(/No API key/);
  });

  it("says what went wrong, never with the key", async () => {
    const fail = (status: number) => new AnthropicProvider({ apiKey: "sk-ant-secret", post: api({}, status).post }).plan("x", []);
    await expect(fail(401)).rejects.toThrow("The API key was refused — check it in Settings › Agent.");
    await expect(fail(429)).rejects.toThrow(/Rate limited/);
    await expect(fail(500)).rejects.toThrow("The API returned an error (500).");
    const offline = new AnthropicProvider({ apiKey: "k", post: async () => { throw new Error("ECONNREFUSED sk-ant-secret"); } });
    const error = await offline.plan("x", []).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as Error).message).toBe("Couldn't reach the Anthropic API.");
    expect(apiError(0)).toBe("Couldn't reach the Anthropic API.");
  });

  it("refuses a declined, cut or malformed reply", async () => {
    const plan = (message: object) => new AnthropicProvider({ apiKey: "k", post: api(message).post }).plan("x", []);
    await expect(plan(reply(TASKS, "refusal"))).rejects.toThrow("Claude declined to draft this request.");
    await expect(plan(reply(TASKS, "max_tokens"))).rejects.toThrow(/too long/);
    await expect(plan({ stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] })).rejects.toThrow("The reply wasn't the expected JSON.");
  });

  it("answers a supervisor in the given schema", async () => {
    const { sent, post } = api(reply({ action: "ask", question: "Which one?" }));
    const p = new AnthropicProvider({ apiKey: "k", post, model: "claude-sonnet-5-5" });
    expect((await p.ask("SYSTEM", "INPUT", { type: "object" })).question).toBe("Which one?");
    const data = JSON.parse(sent[0].body);
    expect([data.system, data.model, data.output_config.format.schema]).toEqual(["SYSTEM", "claude-sonnet-5-5", { type: "object" }]);
    const array = new AnthropicProvider({ apiKey: "k", post: api({ stop_reason: "end_turn", content: [{ type: "text", text: "[1]" }] }).post });
    await expect(array.ask("S", "I", {})).rejects.toThrow("The supervisor's answer wasn't the expected JSON.");
  });
});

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

  it("matches project names as whole words only", async () => {
    const plan = await new FakeProvider().plan("Fix the api-gateway and fix the api", ["api"]);
    expect((plan.tasks as { source: string }[]).map((t) => t.source)).toEqual(["fix the api"]);
    expect(plan.questions).toEqual(["Which project is “Fix the api-gateway” for?"]);
  });
});

describe("the Keychain", () => {
  it("gives the key to security on its standard input, never on its command line", async () => {
    const calls: [string[], string | null][] = [];
    const run: SecurityRunner = async (args, stdin) => {
      calls.push([args, stdin]);
      return { code: 0, stdout: "" };
    };
    const kc = new Keychain(run, "svc", "acct");
    expect((await kc.save("sk-ant-api03-abcdefghijklmnop")).ok).toBe(true);
    const [args, stdin] = calls[0];
    expect(args).toEqual(["-i"]);
    expect(stdin).toContain("sk-ant-api03-abcdefghijklmnop");
    expect(args.some((a) => a.includes("sk-ant"))).toBe(false);
    expect((await kc.save("not a key; rm -rf ~")).ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("reads a key back only when it looks like one", async () => {
    const answer = (code: number, stdout: string): SecurityRunner => async () => ({ code, stdout });
    expect(await new Keychain(answer(0, "sk-ant-api03-abcdefghijklmnop\n")).load()).toBe("sk-ant-api03-abcdefghijklmnop");
    expect(await new Keychain(answer(0, "junk")).load()).toBeNull();
    expect(await new Keychain(answer(44, "")).hasKey()).toBe(false);
  });

  it("keeps a key in memory for tests and the demo", async () => {
    const kc = new MemoryKeychain();
    expect(await kc.load()).toBeNull();
    expect((await kc.save("sk-ant-api03-abcdefghijklmnop")).ok).toBe(true);
    expect(await kc.hasKey()).toBe(true);
    expect(await kc.delete()).toBe(true);
    expect(await kc.hasKey()).toBe(false);
  });
});

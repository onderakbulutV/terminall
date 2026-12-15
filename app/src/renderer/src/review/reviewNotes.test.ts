import { describe, expect, it } from "vitest";
import type { ChatState } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import { anchorOf, codeOf, destinationsFor, isOn, movedNotes, notesOf, pickDestination, reviewMessage, sendReview, type ReviewDestination, type ReviewHands, type ReviewNote } from "./reviewNotes";

const note = (over: Partial<ReviewNote>): ReviewNote =>
  ({ id: "n", repo: "r1", path: "src/app.ts", side: "new", line: 1, code: "x", text: "fix it", ...over });

const session = (over: Partial<SessionRow>): SessionRow => ({
  sid: "s", agent: "claude", name: "api-refactor", color: "", project: "acme-api", cwd: "/code/acme-api", live: true,
  busy: false, status: "idle", statusSince: 0, doing: "", stuck: false, attention: false, started: 0, lastTs: 0, cost: 0,
  costWindow: 0, output: 0, contextPercent: null, model: "", tty: "", terminal: "t1", resume: "", background: false,
  spark: [], tags: [], ...over,
});

const chat = (over: Partial<ChatState>): ChatState =>
  ({ id: "c1", agent: "codex", cwd: "/code/acme-api", status: "idle", sessionId: "", model: "", items: [], ...over });

describe("anchorOf", () => {
  it("anchors an added or unchanged line in the new file and a removed one in the old file", () => {
    expect(anchorOf({ kind: "add", old: null, new: 12, text: "a" })).toEqual({ side: "new", line: 12 });
    expect(anchorOf({ kind: "ctx", old: 9, new: 10, text: "a" })).toEqual({ side: "new", line: 10 });
    expect(anchorOf({ kind: "del", old: 7, new: null, text: "a" })).toEqual({ side: "old", line: 7 });
  });

  it("takes no comment on a heading, a hunk or a note", () => {
    for (const kind of ["file", "meta", "path", "hunk", "note", "plain"] as const) {
      expect(anchorOf({ kind, old: 1, new: 1, text: "" })).toBeNull();
    }
  });

  it("anchors a line of a new file, shown without a diff, in the new file", () => {
    const line = { kind: "src" as const, old: null, new: 3, text: "def keys():" };
    expect(anchorOf(line)).toEqual({ side: "new", line: 3 });
    expect(codeOf(line)).toBe("def keys():");
  });

  it("quotes a line's code without git's mark before it", () => {
    expect(codeOf({ kind: "add", old: null, new: 1, text: "+RATE_LIMIT = 120" })).toBe("RATE_LIMIT = 120");
    expect(codeOf({ kind: "ctx", old: 1, new: 1, text: " pass" })).toBe("pass");
    expect(codeOf({ kind: "hunk", old: null, new: null, text: "@@ -1 +1 @@" })).toBe("@@ -1 +1 @@");
  });

  it("matches a comment to its own line only", () => {
    const n = note({ side: "old", line: 7, code: "x" });
    expect(isOn(n, "r1", "src/app.ts", { kind: "del", old: 7, new: null, text: "-x" })).toBe(true);
    expect(isOn(n, "r1", "src/app.ts", { kind: "add", old: null, new: 7, text: "+x" })).toBe(false);
    expect(isOn(n, "r1", "src/other.ts", { kind: "del", old: 7, new: null, text: "-x" })).toBe(false);
  });

  it("lets go of a line whose number now holds other code, and lists the comment as moved", () => {
    const n = note({ line: 2, code: "limit = 100" });
    const before = [{ kind: "add" as const, old: null, new: 2, text: "+limit = 100" }];
    const after = [{ kind: "add" as const, old: null, new: 2, text: "+window = 60" }, { kind: "add" as const, old: null, new: 3, text: "+limit = 100" }];
    expect(isOn(n, "r1", "src/app.ts", before[0])).toBe(true);
    expect(isOn(n, "r1", "src/app.ts", after[0])).toBe(false);
    expect(movedNotes([n], "r1", "src/app.ts", before)).toEqual([]);
    expect(movedNotes([n], "r1", "src/app.ts", after)).toEqual([n]);
  });
});

describe("notesOf", () => {
  it("lists one repository's comments by file and line", () => {
    const list = [note({ id: "b", path: "b.ts", line: 3 }), note({ id: "x", repo: "r2" }), note({ id: "a2", path: "a.ts", line: 9 }),
      note({ id: "a1", path: "a.ts", line: 2 })];
    expect(notesOf(list, "r1").map((n) => n.id)).toEqual(["a1", "a2", "b"]);
  });
});

describe("reviewMessage", () => {
  it("names each file and line, quotes the line and indents the comment", () => {
    const text = reviewMessage("acme-api", [
      note({ path: "src/b.ts", line: 4, code: "  return 1;", text: "Return the limit instead." }),
      note({ path: "src/a.ts", side: "old", line: 2, code: "const x = 1;", text: "Why was this removed?\nIt is still used." }),
    ]);
    expect(text).toBe([
      "I reviewed your changes in acme-api and left 2 comments on the diff. Please address each one, then tell me what you changed.",
      "",
      "1. src/a.ts, removed line 2: `const x = 1;`",
      "   Why was this removed?",
      "   It is still used.",
      "",
      "2. src/b.ts, line 4: `return 1;`",
      "   Return the limit instead.",
    ].join("\n"));
  });

  it("speaks of one comment in the singular", () => {
    expect(reviewMessage("docs-site", [note({})])).toMatch(/^I reviewed your changes in docs-site and left a comment on the diff\. Please address it,/);
  });
});

describe("destinationsFor", () => {
  it("offers the sessions in terminALL's terminals and the open chats in the repository, ready ones first", () => {
    const list = destinationsFor("/code/acme-api", [
      session({ terminal: "busy", status: "working", name: "busy-one" }),
      session({ terminal: "t1", status: "input?", cwd: "/code/acme-api/src" }),
      session({ terminal: null, name: "in-terminal-app" }),
      session({ terminal: "t3", cwd: "/code/docs-site" }),
      session({ terminal: "t4", live: false, status: "closed" }),
      session({ terminal: "t5", background: true }),
    ], [chat({}), chat({ id: "c2", status: "ended" }), chat({ id: "c3", cwd: "/code/acme-api-old" })]);
    expect(list.map((d) => `${d.kind}:${d.id}:${d.ready}`)).toEqual(["chat:c1:true", "terminal:busy:false", "terminal:t1:false"]);
    expect(list[0].label).toBe("Codex · acme-api · Codex chat");
    expect(list[2].label).toBe("api-refactor · Claude Code");
  });

  it("won't type into a session waiting for an answer: the message would answer its question", () => {
    const [waiting] = destinationsFor("/code/acme-api", [session({ status: "input?" })], []);
    expect(waiting.blocked).toBe("api-refactor is waiting for your answer. Answer it first, then send the comments.");
  });

  it("offers nothing without a repository folder", () => {
    expect(destinationsFor("", [session({})], [chat({})])).toEqual([]);
  });

  it("keeps the destination chosen before while it is still offered", () => {
    const list = destinationsFor("/code/acme-api", [session({ terminal: "t1" }), session({ terminal: "t2" })], []);
    expect(pickDestination(list, "terminal:t2")?.id).toBe("t2");
    expect(pickDestination(list, "terminal:gone")?.id).toBe("t1");
    expect(pickDestination([], null)).toBeNull();
  });
});

describe("sendReview", () => {
  const to = (over: Partial<ReviewDestination>): ReviewDestination => ({ kind: "terminal", id: "t1", agent: "claude", label: "x", ready: true, ...over });
  const hands = (over: Partial<ReviewHands> = {}): ReviewHands & { typed: string[]; sent: string[] } => {
    const typed: string[] = [];
    const sent: string[] = [];
    return { typed, sent, typeInto: (id, text) => { typed.push(`${id}:${text}`); return true; },
      sendChat: async (id, text) => { sent.push(`${id}:${text}`); }, ...over };
  };

  it("types the message into the terminal", async () => {
    const h = hands();
    expect(await sendReview(to({}), "fix it", h)).toEqual({ sent: true });
    expect(h.typed).toEqual(["t1:fix it"]);
  });

  it("sends the message to the chat", async () => {
    const h = hands();
    expect(await sendReview(to({ kind: "chat", id: "c1" }), "fix it", h)).toEqual({ sent: true });
    expect(h.sent).toEqual(["c1:fix it"]);
  });

  it("types nothing into a session waiting for an answer", async () => {
    const h = hands();
    expect(await sendReview(to({ blocked: "Answer it first." }), "fix it", h)).toEqual({ notNow: "Answer it first." });
    expect(h.typed).toEqual([]);
  });

  it("fails when the terminal is gone or the chat refuses", async () => {
    expect(await sendReview(to({}), "m", hands({ typeInto: () => false }))).toEqual({ failed: "That terminal was closed." });
    const refused = new Error("The chat has ended.");
    expect(await sendReview(to({ kind: "chat" }), "m", hands({ sendChat: async () => { throw refused; } }))).toEqual({ failed: refused });
  });
});

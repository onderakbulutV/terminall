import { describe, expect, it } from "vitest";
import { ProgramRecords } from "./programStatus";

const b64 = (s: string) => Buffer.from(s).toString("base64");
const after = (...reports: string[]) => { const r = new ProgramRecords(); for (const x of reports) r.take(x); return r.now(); };

describe("what a program says of itself", () => {
  it("is its last report, each replacing the one before", () => {
    expect(after("state=idle:app=grok")).toEqual({ state: "idle", kind: "", app: "grok", message: "" });
    expect(after("state=working:app=grok", `state=blocked:kind=permission:app=grok:msg=${b64("Run npm test?")}`))
      .toEqual({ state: "blocked", kind: "permission", app: "grok", message: "Run npm test?" });
    expect(after("state=blocked:kind=permission", "state=working")).toMatchObject({ state: "working", kind: "" });
  });

  it("is waiting when a part of it waits, whatever the rest does", () => {
    expect(after("state=blocked:kind=question:id=s1/helper", "state=working:app=grok")).toMatchObject({ state: "blocked", kind: "question", app: "grok" });
    expect(after("state=blocked:id=s1/helper", "state=working", "state=clear:id=s1")).toMatchObject({ state: "working" });
    expect(after("state=working", "state=clear")).toBeNull();
  });

  it("ends with the program, except what you have yet to see", () => {
    const r = new ProgramRecords();
    r.take("state=blocked");
    r.prompt();
    expect(r.now()).toBeNull();
    r.take("state=done");
    r.prompt();
    expect(r.now()?.state).toBe("done");
  });

  it("is left as it was by a report that isn't right", () => {
    for (const bad of ["state=sleeping", "app=grok", `state=idle:msg=${b64("two\nlines")}`, "state=idle:msg=a", "state=idle:msg=/w==", "state=idle:id=a//b",
      `state=idle:msg=${"A".repeat(2736)}`, `state=idle:x=${"a".repeat(5000)}`]) expect(after("state=working", bad)?.state).toBe("working");
    expect(after("nonsense:state=idle:later=1:app=a b")).toMatchObject({ state: "idle", app: "" });
    expect(after(`state=blocked:msg=${b64("ab\u202ecd")}`)?.message).toBe("abcd");
  });

  it("answers only the question whether it is known", () => {
    const r = new ProgramRecords();
    expect([r.take("?"), r.take("state=idle"), r.take("?x")]).toEqual([true, false, false]);
  });

  it("keeps a limited number of reports", () => {
    const r = new ProgramRecords();
    r.take("state=blocked:id=first");
    for (let i = 0; i < 64; i++) r.take(`state=working:id=w${i}`);
    expect(r.now()).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { asPaste, nextSend, type SendTarget } from "./sendFlow";

const inApp: SendTarget = { sid: "s1", name: "api", terminal: "t1", live: true };

describe("nextSend", () => {
  it("types the text as a paste first, and submits it on the second Enter", () => {
    expect(nextSend("fix the bug", inApp, null)).toMatchObject({ kind: "type", terminal: "t1", data: asPaste("fix the bug") });
    expect(nextSend("", inApp, "s1")).toMatchObject({ kind: "submit", terminal: "t1", data: "\r" });
  });

  it("never submits for a session it didn't type into", () => {
    expect(nextSend("", inApp, null).kind).toBe("refuse");
    expect(nextSend("", inApp, "other").kind).toBe("refuse");
    expect(nextSend("   ", inApp, null).kind).toBe("refuse");
  });

  it("refuses without a session, for a closed one, and for one outside the app", () => {
    expect(nextSend("hi", null, null).kind).toBe("refuse");
    expect(nextSend("hi", { ...inApp, live: false }, null).note).toBe("api is closed.");
    expect(nextSend("hi", { ...inApp, terminal: null }, null).note).toContain("outside terminALL");
  });

  it("keeps line breaks inside the paste", () => {
    expect(asPaste("a\nb")).toBe("\x1b[200~a\nb\x1b[201~");
  });
});

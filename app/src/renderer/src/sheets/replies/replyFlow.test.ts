import { describe, expect, it } from "vitest";
import type { ReplyTarget } from "@shared/queries";
import { asPaste } from "../../dashboard/sendFlow";
import { NOT_LISTED, nextReply, oneLineReply, replyAction, replyInfo } from "./replyFlow";

const target: ReplyTarget = { sid: "s1", name: "api-refactor", provider: "Claude", tty: "ttys003", live: true, terminal: "t1" };

describe("the replies view's reply field", () => {
  it("types the reply into the viewed session as one line, then submits it on an empty send", () => {
    expect(nextReply("first line\nsecond line", target, null))
      .toMatchObject({ kind: "type", terminal: "t1", data: asPaste("first line second line") });
    expect(nextReply("", target, "s1")).toMatchObject({ kind: "submit", terminal: "t1", data: "\r" });
    expect(replyAction("", "s1", "s1")).toBe("Submit");
    expect(replyAction("more", "s1", "s1")).toBe("Type into session");
    expect(replyAction("", "s1", "other")).toBe("Type into session");
  });

  it("never submits text typed into another session", () => {
    expect(nextReply("", target, "other")).toEqual({ kind: "refuse", note: "Write a reply first." });
  });

  it("sends nothing to a session no longer listed, closed or outside the app", () => {
    expect(nextReply("hello", null, null)).toEqual({ kind: "refuse", note: NOT_LISTED });
    expect(nextReply("hello", { ...target, live: false, terminal: null }, null).note).toBe("api-refactor is closed.");
    expect(nextReply("hello", { ...target, terminal: null }, null).note).toContain("outside terminALL");
  });

  it("squeezes line breaks and says where it goes", () => {
    expect(oneLineReply("a\r\n\n  b\nc")).toBe("a b c");
    expect(replyInfo("api-refactor")[0]).toContain("Sends to api-refactor");
  });
});

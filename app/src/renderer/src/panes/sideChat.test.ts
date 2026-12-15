import { describe, expect, it } from "vitest";
import type { Tab } from "../store/tabs";
import { sideChatFor } from "./sideChat";

const terminal = { id: "t-1", kind: "terminal", title: "zsh", workspace: "w-1" } as Tab;

describe("the side panel's chat button", () => {
  it("follows the session in the middle's terminal, offers a new chat in a plain terminal, and nothing elsewhere", () => {
    expect(sideChatFor(terminal, { sid: "s-1", name: "api" }, "/p")).toEqual({ kind: "follow", terminal: "t-1", sid: "s-1", name: "api" });
    expect(sideChatFor(terminal, undefined, "/p")).toEqual({ kind: "new", terminal: "t-1", cwd: "/p", workspace: "w-1" });
    expect(sideChatFor(terminal, undefined, undefined).kind).toBe("none");
    expect(sideChatFor({ id: "o", kind: "overview", title: "Overview" } as Tab, undefined, "/p").kind).toBe("none");
    expect(sideChatFor(undefined, undefined, undefined).kind).toBe("none");
  });
});

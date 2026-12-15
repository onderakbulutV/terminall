import { describe, expect, it } from "vitest";
import type { Workspace } from "@shared/workspaces";
import type { Tab } from "../store/tabs";
import { newChatPlace, sideChatFor } from "./sideChat";

const terminal = { id: "t-1", kind: "terminal", name: "Terminal 1", title: "", workspace: "w-1" } as Tab;
const overview = { id: "overview", kind: "overview", name: "Overview", title: "" } as Tab;
const workspaces: Workspace[] = [{ id: "w-0", name: "first", folders: ["/first"] }, { id: "w-1", name: "shop", folders: ["/shop", "/shop-api"] }];

describe("the side panel's chat button", () => {
  it("follows the session in the middle's terminal, and nothing for a plain terminal or another tab", () => {
    expect(sideChatFor(terminal, { sid: "s-1", name: "api" })).toEqual({ kind: "follow", terminal: "t-1", sid: "s-1", name: "api" });
    expect(sideChatFor(terminal, undefined)).toEqual({ kind: "none", why: "Current session chat: no Claude Code or Codex session in this terminal" });
    expect(sideChatFor(overview, undefined).kind).toBe("none");
    expect(sideChatFor(undefined, undefined).kind).toBe("none");
  });
});

describe("a new chat of its own", () => {
  it("starts in the middle's folder, else its workspace's, else the first workspace's, else the home folder", () => {
    expect(newChatPlace(terminal, "/shop/web", workspaces, "/home")).toEqual({ cwd: "/shop/web", workspace: "w-1" });
    expect(newChatPlace(terminal, undefined, workspaces, "/home")).toEqual({ cwd: "/shop", workspace: "w-1" });
    expect(newChatPlace(overview, undefined, workspaces, "/home")).toEqual({ cwd: "/first", workspace: "w-0" });
    expect(newChatPlace({ ...terminal, workspace: undefined }, "/elsewhere", workspaces, "/home")).toEqual({ cwd: "/elsewhere", workspace: undefined });
    expect(newChatPlace(overview, undefined, [], "/home")).toEqual({ cwd: "/home", workspace: undefined });
  });
});

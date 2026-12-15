import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Workspace } from "@shared/workspaces";
import type { Tab } from "../store/tabs";
import { currentSession, newChatPlace, noSessionWhy } from "./sideChat";

const terminal = { id: "t-1", kind: "terminal", name: "Terminal 1", title: "", workspace: "w-1" } as Tab;
const overview = { id: "overview", kind: "overview", name: "Overview", title: "" } as Tab;
const workspaces: Workspace[] = [{ id: "w-0", name: "first", folders: ["/first"] }, { id: "w-1", name: "shop", folders: ["/shop", "/shop-api"] }];
const row = (over: Partial<SessionRow>) => ({ sid: "s-1", name: "api", live: true, terminal: null, ...over }) as SessionRow;

describe("the session the middle shows", () => {
  it("is the one running in its terminal, or the one its session tab shows", () => {
    expect(currentSession(terminal, [row({ terminal: "t-1" })])).toEqual({ sid: "s-1", name: "api" });
    expect(currentSession(terminal, [row({ terminal: "t-2" })])).toBeNull();
    expect(currentSession(terminal, [row({ terminal: "t-1", live: false })])).toBeNull();
    expect(currentSession({ id: "session:s-9", kind: "session", name: "x", title: "", sid: "s-9" } as Tab, [row({ sid: "s-9", name: "web" })]))
      .toEqual({ sid: "s-9", name: "web" });
    expect(currentSession(overview, [row({ terminal: "t-1" })])).toBeNull();
    expect(noSessionWhy(terminal)).toContain("this terminal");
    expect(noSessionWhy(overview)).toContain("Show a terminal");
  });
});

describe("a chat of the side panel's own", () => {
  it("starts in the middle's folder, else its workspace's, else the first workspace's, else the home folder", () => {
    expect(newChatPlace(terminal, "/shop/web", workspaces, "/home")).toEqual({ cwd: "/shop/web", workspace: "w-1" });
    expect(newChatPlace(terminal, undefined, workspaces, "/home")).toEqual({ cwd: "/shop", workspace: "w-1" });
    expect(newChatPlace(overview, undefined, workspaces, "/home")).toEqual({ cwd: "/first", workspace: "w-0" });
    expect(newChatPlace({ ...terminal, workspace: undefined }, "/elsewhere", workspaces, "/home")).toEqual({ cwd: "/elsewhere", workspace: undefined });
    expect(newChatPlace(overview, undefined, [], "/home")).toEqual({ cwd: "/home", workspace: undefined });
  });
});

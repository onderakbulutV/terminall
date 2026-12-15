import { beforeEach, describe, expect, it } from "vitest";
import { activeTab, chatTabId, focusedTab, GIT_TAB_ID, lettersFree, OVERVIEW_ID, terminalTabs, useTabs } from "./tabs";

const state = () => useTabs.getState();
const ids = () => state().tabs.map((t) => t.id);

describe("tabs", () => {
  beforeEach(() => useTabs.setState({ tabs: [{ id: OVERVIEW_ID, kind: "overview", name: "Overview", title: "" }], activeId: OVERVIEW_ID, sideView: "chat", sideChat: null, sideOpen: false, sideFocused: false, opened: 0 }));

  it("starts on the overview and shows a new terminal at once", () => {
    expect(activeTab(state())?.kind).toBe("overview");
    state().add("a");
    state().add("b");
    expect(ids()).toEqual([OVERVIEW_ID, "a", "b"]);
    expect(state().activeId).toBe("b");
    expect(terminalTabs(state().tabs).map((t) => t.name)).toEqual(["Terminal 1", "Terminal 2"]);
  });

  it("opens a terminal behind the shown tab when asked", () => {
    state().add("a", "Work", true);
    expect(state().activeId).toBe(OVERVIEW_ID);
    expect(state().tabs[1].name).toBe("Work");
  });

  it("keeps one tab per view and per session, taking the latest arguments", () => {
    state().openView("timeline", "Timeline", { sid: "s1" });
    state().add("a");
    state().openView("timeline", "Timeline", { sid: "s2" });
    expect(ids()).toEqual([OVERVIEW_ID, "view:timeline", "a"]);
    expect(activeTab(state())?.view).toEqual({ kind: "timeline", args: { sid: "s2" } });
    state().openSession("s9", "api-refactor");
    state().openSession("s9", "api-refactor");
    expect(ids().filter((id) => id === "session:s9")).toHaveLength(1);
    expect(activeTab(state())).toMatchObject({ kind: "session", sid: "s9", name: "api-refactor" });
  });

  it("shows the neighbour of a closed tab: the next one, else the one before", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().select("b");
    state().remove("b");
    expect(state().activeId).toBe("c");
    state().remove("c");
    expect(state().activeId).toBe("a");
  });

  it("can close the overview and bring it back first in line", () => {
    state().add("a");
    state().remove(OVERVIEW_ID);
    expect(ids()).toEqual(["a"]);
    state().showOverview();
    expect(ids()).toEqual([OVERVIEW_ID, "a"]);
    expect(state().activeId).toBe(OVERVIEW_ID);
  });

  it("moves to the next and previous tab, round the ends", () => {
    for (const id of ["a", "b"]) state().add(id);
    state().selectNext(1);
    expect(state().activeId).toBe(OVERVIEW_ID);
    state().selectNext(-1);
    expect(state().activeId).toBe("b");
  });

  it("shows the tab in a place with ⌘1 to ⌘8, and the last one with ⌘9", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().selectAt(2);
    expect(state().activeId).toBe("a");
    state().selectAt(1);
    expect(state().activeId).toBe(OVERVIEW_ID);
    state().selectAt(9);
    expect(state().activeId).toBe("c");
    state().selectAt(7);                                  // no seventh tab: nothing changes
    expect(state().activeId).toBe("c");
  });

  it("frees the one-letter keys only on the overview and session tabs", () => {
    expect(lettersFree(state())).toBe(true);
    state().add("a");
    expect(lettersFree(state())).toBe(false);
    state().openView("library", "Library");
    expect(lettersFree(state())).toBe(false);
    state().openSession("s1", "x");
    expect(lettersFree(state())).toBe(true);
  });

  it("takes the title a terminal's shell gives", () => {
    state().add("a");
    state().rename("a", "~/projects");
    expect(state().tabs[1].title).toBe("~/projects");
  });

  it("moves a tab along the top", () => {
    state().add("a");
    state().add("b");
    state().move("b", 0);
    expect(ids()).toEqual(["b", OVERVIEW_ID, "a"]);
    state().move("b", 9);
    expect(ids()).toEqual([OVERVIEW_ID, "a", "b"]);
  });

  it("shows a view in the side panel, keeps it while hidden, and leaves the middle's tabs alone", () => {
    state().add("a");
    state().showSideView("session");
    expect(state()).toMatchObject({ sideView: "session", sideOpen: true, sideFocused: true, activeId: "a" });
    state().toggleSide();
    expect(state()).toMatchObject({ sideView: "session", sideOpen: false, sideFocused: false });
    state().toggleSide();
    expect(state()).toMatchObject({ sideView: "session", sideOpen: true });
    state().openGitPanel();
    expect(state()).toMatchObject({ sideView: "git", sideOpen: true, activeId: "a" });
    expect(ids()).toEqual([OVERVIEW_ID, "a"]);                // no tab for source control
  });

  it("goes through every tab with the keys, the side panel having none", () => {
    state().add("a");
    state().add("b");
    state().showSideView("git");
    state().selectAt(9);
    expect(state().activeId).toBe("b");
    state().selectNext(1);
    expect(state().activeId).toBe(OVERVIEW_ID);
    state().remove(OVERVIEW_ID);
    expect(state().activeId).toBe("a");
  });

  it("closes nothing in the middle with ⌘W while you are in the side panel", () => {
    state().add("a");
    state().showSideView("chat");
    expect(focusedTab(state())).toBeUndefined();
    state().focusSide(false);
    expect(focusedTab(state())?.id).toBe("a");
    state().toggleSide();
    state().focusSide(true);                                   // hidden, it can't be where you are
    expect(focusedTab(state())?.id).toBe("a");
  });

  it("shows the side panel's own chat there, never as a tab, and forgets it when asked", () => {
    state().setSideChat("c1");
    expect(state()).toMatchObject({ sideChat: "c1", sideView: "chat", sideOpen: true });
    state().showSideView("git");
    state().openChat("c1", "Claude · api");                    // chosen in the sidebar: shown in the side panel
    expect(state()).toMatchObject({ sideView: "chat", sideOpen: true });
    expect(ids()).not.toContain(chatTabId("c1"));
    state().openChat("c2", "Codex · web");                     // another chat opens as a tab in the middle
    expect(state().activeId).toBe(chatTabId("c2"));
    state().setSideChat(null);
    expect(state().sideChat).toBeNull();
  });

  it("opens a diff or a pull request in the middle, in the one Git tab", () => {
    state().openGitPanel();
    state().openGit({ kind: "file", repo: "r", path: "a.ts" }, "a.ts");
    expect(state()).toMatchObject({ activeId: GIT_TAB_ID, sideView: "git", sideOpen: true });
    state().openGit({ kind: "pull", repo: "r", number: 7 }, "#7");
    expect(state().tabs.filter((t) => t.id === GIT_TAB_ID)).toHaveLength(1);
    expect(activeTab(state())?.git).toEqual({ kind: "pull", repo: "r", number: 7 });
  });
});

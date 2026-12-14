import { beforeEach, describe, expect, it } from "vitest";
import { activeTab, focusedTab, GIT_PANEL_TAB_ID, GIT_TAB_ID, lettersFree, OVERVIEW_ID, sideTab, stripTabs, terminalTabs, useTabs } from "./tabs";

const state = () => useTabs.getState();
const ids = () => state().tabs.map((t) => t.id);

describe("tabs", () => {
  beforeEach(() => useTabs.setState({ tabs: [{ id: OVERVIEW_ID, kind: "overview", name: "Overview", title: "" }], activeId: OVERVIEW_ID, sideTabs: [], sideId: null, sideOpen: false, sideFocused: false, opened: 0 }));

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

  it("opens a tab to the side, the middle showing its neighbour, and takes you there", () => {
    state().add("a");
    state().add("b");
    state().openToSide("b");
    expect(state()).toMatchObject({ activeId: "a", sideId: "b", sideFocused: true });
    expect(focusedTab(state())?.id).toBe("b");
    state().select("a");
    expect(state()).toMatchObject({ activeId: "a", sideFocused: false });
    state().select("b");
    expect(state()).toMatchObject({ activeId: "a", sideFocused: true });
    state().openToSide(OVERVIEW_ID);
    expect(state().sideId).toBe("b");
    state().openToSide("a");                    // another tab goes beside the one there, which stays in the side panel
    expect(state()).toMatchObject({ activeId: OVERVIEW_ID, sideTabs: ["b", "a"], sideId: "a" });
    state().select("b");
    expect(state()).toMatchObject({ sideId: "b", sideFocused: true });
  });

  it("goes through the middle's tabs only, and keeps the side panel's tab when the middle's closes", () => {
    state().add("a");
    state().add("b");
    state().openToSide("a");
    state().selectNext(1);
    expect(state().activeId).toBe(OVERVIEW_ID);
    state().selectNext(1);
    expect(state().activeId).toBe("b");
    state().remove("b");
    expect(state()).toMatchObject({ activeId: OVERVIEW_ID, sideId: "a" });
    state().remove(OVERVIEW_ID);
    expect(state()).toMatchObject({ activeId: null, sideId: "a" });   // the side panel keeps its tab
    state().toMiddle("a");
    expect(state()).toMatchObject({ activeId: "a", sideTabs: [], sideId: null, sideOpen: false });
  });

  it("hides the side panel keeping its tab, shows it again with it, and takes its tab to the middle", () => {
    state().add("a");
    state().add("b");
    state().openToSide("a");
    state().toggleSide();
    expect(state()).toMatchObject({ sideId: "a", sideOpen: false, sideFocused: false });
    expect(sideTab(state())).toBeUndefined();
    expect(focusedTab(state())?.id).toBe("b");
    state().select("a");                       // its tab along the top shows the panel again
    expect(state()).toMatchObject({ sideOpen: true, sideFocused: true, activeId: "b" });
    state().toMiddle("a");
    expect(state()).toMatchObject({ sideId: null, sideOpen: false, activeId: "a" });
    expect(ids()).toContain("a");
  });

  it("closes the side panel when its tab closes, and shows an empty one when asked", () => {
    state().add("a");
    state().add("b");
    state().openToSide("a");
    state().remove("a");
    expect(state()).toMatchObject({ activeId: "b", sideId: null, sideOpen: false });
    state().toggleSide();
    expect(state()).toMatchObject({ sideId: null, sideOpen: true });
  });

  it("opens a diff or a pull request in the middle, in the one Git tab, which can't go to the side", () => {
    state().openGitPanel();
    expect(state().sideId).toBe(GIT_PANEL_TAB_ID);
    state().openGit({ kind: "file", repo: "r", path: "a.ts" }, "a.ts");
    expect(state().activeId).toBe(GIT_TAB_ID);
    expect(state().sideId).toBe(GIT_PANEL_TAB_ID);
    state().openGit({ kind: "pull", repo: "r", number: 7 }, "#7");
    expect(state().tabs.filter((t) => t.id === GIT_TAB_ID)).toHaveLength(1);
    expect(activeTab(state())?.git).toEqual({ kind: "pull", repo: "r", number: 7 });
    state().select(OVERVIEW_ID);
    state().openToSide(GIT_TAB_ID);                         // needs the middle's room
    expect(state().sideTabs).toEqual([GIT_PANEL_TAB_ID]);
    state().openToSide(OVERVIEW_ID);
    expect(state().sideTabs).toEqual([GIT_PANEL_TAB_ID]);
  });

  it("keeps the side panel's tabs, source control among them, out of the middle's strip and keys", () => {
    state().add("a");
    state().openGitPanel();
    expect(stripTabsIds()).toEqual([OVERVIEW_ID, "a"]);
    state().selectAt(9);
    expect(state().activeId).toBe("a");
    state().selectNext(1);
    expect(state().activeId).toBe(OVERVIEW_ID);
    state().openToSide("a");
    expect(state()).toMatchObject({ sideTabs: [GIT_PANEL_TAB_ID, "a"], sideId: "a" });   // beside source control
    expect(stripTabsIds()).toEqual([OVERVIEW_ID]);           // the side panel's tabs are in its own strip
    state().openGitPanel();
    expect(state().sideId).toBe(GIT_PANEL_TAB_ID);
    state().toMiddle(GIT_PANEL_TAB_ID);
    expect(state().sideId).toBe(GIT_PANEL_TAB_ID);            // source control stays in the side panel
    state().remove("a");
    expect(state()).toMatchObject({ sideTabs: [GIT_PANEL_TAB_ID], sideOpen: true });
  });
});

const stripTabsIds = () => stripTabs(state().tabs, state().sideTabs).map((t) => t.id);
